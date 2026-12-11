#!/usr/bin/env node
// Import an old OpenEvsys (1.x / 2.x) MySQL backup into OpenEvsys 2026.
//
//   node scripts/import-legacy.mjs backup.sql [--media /path/to/old/media]
//
// Reads the INSERT statements of a mysqldump file and writes:
//   import-data.local.sql   SQL to run with:  npx wrangler d1 execute openevsys --remote --file import-data.local.sql
//   import-files.local.sh   commands that upload the old document files to R2 (if --media is given)
//   import-report.local.txt what was imported, skipped, and which old users to re-invite
// Nothing is sent anywhere by this script; it only reads the backup and writes files.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dump = args.find((a) => !a.startsWith('--'));
const mediaIdx = args.indexOf('--media');
const media = mediaIdx >= 0 ? args[mediaIdx + 1] : null;
if (!dump) {
  console.error('Usage: node scripts/import-legacy.mjs backup.sql [--media /old/openevsys/media]');
  process.exit(1);
}

// Our tables and columns, read from the generated schema.
const schema = fs.readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');
const ours = {};
for (const m of schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\n\);/g)) {
  ours[m[1]] = new Set(
    m[2]
      .split('\n')
      .map((l) => l.trim().split(/\s+/)[0])
      .filter(Boolean),
  );
}
// The record tables carried over from the old database, under the same names.
const ENTITIES = [
  'event',
  'person',
  'act',
  'involvement',
  'information',
  'intervention',
  'chain_of_events',
  'biographic_details',
  'address',
  'arrest',
  'killing',
  'torture',
  'destruction',
];
const idCol = (e) => `${e}_record_number`;

// ---- tiny mysqldump reader ----
const sql = fs.readFileSync(dump, 'utf8');
// Yields every INSERT statement of the dump as { table, cols, rows }, reading quoted strings and escapes by hand so no SQL is ever executed.
function* inserts() {
  const re = /INSERT INTO\s+`?(\w+)`?\s*(?:\(([^)]*)\))?\s*VALUES\s*/gi;
  let m;
  while ((m = re.exec(sql))) {
    const table = m[1];
    const cols = m[2] ? m[2].split(',').map((c) => c.trim().replace(/`/g, '')) : null;
    let i = re.lastIndex;
    const rows = [];
    while (i < sql.length) {
      while (/\s|,/.test(sql[i])) i++;
      if (sql[i] === ';') {
        i++;
        break;
      }
      if (sql[i] !== '(') break;
      i++;
      const row = [];
      for (;;) {
        while (/\s/.test(sql[i])) i++;
        if (sql[i] === "'") {
          i++;
          let v = '';
          for (;;) {
            const ch = sql[i];
            if (ch === '\\') {
              const n = sql[i + 1];
              v += n === 'n' ? '\n' : n === 'r' ? '\r' : n === 't' ? '\t' : n === '0' ? '\0' : n;
              i += 2;
              continue;
            }
            if (ch === "'" && sql[i + 1] === "'") {
              v += "'";
              i += 2;
              continue;
            }
            if (ch === "'") {
              i++;
              break;
            }
            v += ch;
            i++;
          }
          row.push(v);
        } else {
          const t = /^[^,)\s]+/.exec(sql.slice(i, i + 64))[0];
          i += t.length;
          row.push(t.toUpperCase() === 'NULL' ? null : t);
        }
        while (/\s/.test(sql[i])) i++;
        if (sql[i] === ',') {
          i++;
          continue;
        }
        if (sql[i] === ')') {
          i++;
          break;
        }
      }
      rows.push(row);
    }
    re.lastIndex = i;
    yield { table, cols, rows };
  }
}
// Column order for dumps written without column lists, from the CREATE TABLE statements.
const createCols = {};
for (const m of sql.matchAll(
  /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?`?(\w+)`?\s*\(([\s\S]*?)\)\s*(?:ENGINE|;)/gi,
)) {
  createCols[m[1]] = m[2]
    .split('\n')
    .map((l) => l.trim())
    .filter(
      (l) => /^`?\w+`?\s/.test(l) && !/^(PRIMARY|KEY|UNIQUE|CONSTRAINT|FOREIGN|INDEX)\b/i.test(l),
    )
    .map((l) => l.split(/\s+/)[0].replace(/`/g, ''));
}

const q = (v) =>
  v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
const clean = (v) =>
  v == null || v === '' || v === '0000-00-00' || v === '0000-00-00 00:00:00' ? null : v;
const out = [
  '-- OpenEvsys 2026 import from ' + path.basename(dump),
  'PRAGMA defer_foreign_keys = ON;',
];
const report = [];
const counts = {};
const skippedCols = {};
const files = [];
const users = [];
const mgmt = [];
const docs = {};
const docMeta = {};
// Multiple-choice answers lived in tables named mlt_<entity>_<field>; longest entity names first so "chain_of_events" is matched before "event".
const multiPrefixes = ENTITIES.slice().sort((a, b) => b.length - a.length);

for (const { table, cols: c0, rows } of inserts()) {
  const cols =
    c0 ??
    createCols[table] ??
    (table === 'supporting_docs'
      ? ['doc_id', 'uri']
      : table.startsWith('mlt_')
        ? ['vocab_number', 'record_number']
        : /_doc$/.test(table)
          ? ['doc_id', 'record_number', 'linked_by', 'linked_date']
          : null);
  if (!cols) {
    report.push(`Skipped ${table}: no column list found.`);
    continue;
  }
  const obj = (r) => Object.fromEntries(cols.map((c, i) => [c, clean(r[i])]));
  if (ENTITIES.includes(table)) {
    for (const r of rows) {
      const o = obj(r);
      const keep = {};
      for (const [k, v] of Object.entries(o)) {
        if (ours[table].has(k)) keep[k] = v;
        else if (!['files', 'related_person_record_number'].includes(k))
          (skippedCols[table] ??= new Set()).add(k);
      }
      if (!keep[idCol(table)]) continue;
      const ks = Object.keys(keep);
      out.push(
        `INSERT OR REPLACE INTO ${table} (${ks.join(',')}) VALUES (${ks.map((k) => q(keep[k])).join(',')});`,
      );
      counts[table] = (counts[table] ?? 0) + 1;
    }
  } else if (table === 'management') {
    for (const r of rows) mgmt.push(obj(r));
  } else if (table.startsWith('mlt_') && table !== 'mlt_geometry') {
    const rest = table.slice(4);
    const ent = multiPrefixes.find((e) => rest.startsWith(e + '_'));
    if (!ent) {
      report.push(`Skipped ${table}: unknown record type.`);
      continue;
    }
    const field = rest.slice(ent.length + 1);
    for (const r of rows) {
      const o = obj(r);
      if (o.vocab_number && o.record_number)
        out.push(
          `INSERT OR IGNORE INTO multi (entity, record, field, vocab) VALUES (${q(ent)},${q(o.record_number)},${q(field)},${q(o.vocab_number)});`,
        );
    }
    counts['thesaurus links'] = (counts['thesaurus links'] ?? 0) + rows.length;
  } else if (table === 'mt_vocab') {
    for (const r of rows) {
      const o = obj(r);
      out.push(
        `INSERT OR REPLACE INTO vocab (vocab_number,huri_code,list_code,en,fr,es,visible,term_order,parent,level) VALUES (${q(o.vocab_number)},${q(o.huri_code)},${Number(o.list_code)},${q(o.english)},${q(o.french)},${q(o.otherlanguages)},${o.visible === 'n' ? 0 : 1},${Number(o.term_order) || 0},${o.parent_vocab_number && o.parent_vocab_number !== '0' ? q(o.parent_vocab_number) : 'NULL'},${Math.max(0, Number(o.term_level) || 0)});`,
      );
    }
    counts['thesaurus terms (incl. your local edits)'] = rows.length;
  } else if (table === 'supporting_docs') {
    for (const r of rows) {
      const o = obj(r);
      docs[o.doc_id] = o.uri;
    }
  } else if (table === 'supporting_docs_meta') {
    for (const r of rows) {
      const o = obj(r);
      docMeta[o.doc_id] = o;
    }
  } else if (/^(event|person|act|information|involvement|intervention)_doc$/.test(table)) {
    const ent = table.replace(/_doc$/, '');
    for (const r of rows) {
      const o = obj(r);
      if (o.doc_id && o.record_number)
        out.push(
          `INSERT OR IGNORE INTO doc_link (doc_id, entity, record, linked_by) VALUES (${q(o.doc_id)},${q(ent)},${q(o.record_number)},${q(o.linked_by)});`,
        );
    }
    counts['document links'] = (counts['document links'] ?? 0) + rows.length;
  } else if (table === 'user' || table === 'users' || table === 'user_profile') {
    for (const r of rows) {
      const o = obj(r);
      if (o.username) users.push(o.username);
    }
  }
}

// management data lives on each record now
const MG = [
  'date_received',
  'date_of_entry',
  'entered_by',
  'project_title',
  'comments',
  'record_grouping',
  'date_updated',
  'updated_by',
  'monitoring_status',
];
for (const m of mgmt) {
  const e = String(m.entity_type ?? '').toLowerCase();
  if (!ENTITIES.includes(e)) continue;
  const sets = MG.filter((k) => ours[e].has(k) && m[k] != null).map((k) => `${k} = ${q(m[k])}`);
  if (m.entered_by) sets.push(`created_by = ${q(m.entered_by)}`);
  if (sets.length)
    out.push(`UPDATE ${e} SET ${sets.join(', ')} WHERE ${idCol(e)} = ${q(m.entity_id)};`);
}
counts['management records'] = mgmt.length;

// documents
const allDocIds = new Set([...Object.keys(docs), ...Object.keys(docMeta)]);
for (const id of allDocIds) {
  const m = docMeta[id] ?? {};
  const uri = docs[id];
  const fileName = uri ? path.basename(uri) : null;
  const key = fileName ? `docs/${id}/legacy-${fileName.replace(/[^\w.()-]/g, '_')}` : null;
  out.push(
    `INSERT OR REPLACE INTO document (doc_id,title,creator,description,datecreated,datesubmitted,type,language,format,url,file_name,r2_key,confidentiality) VALUES (${[id, m.title || fileName || id, m.creator, m.description, m.datecreated, m.datesubmitted, m.type, m.language, m.format, m.url, fileName, media && fileName ? key : null, 'y'].map(q).join(',')});`,
  );
  if (media && fileName) {
    const local = path.join(media, uri.replace(/^.*?media[\\/]/, ''));
    files.push(
      `npx wrangler r2 object put ${q('openevsys-documents/' + key)} --file ${q(local)} --remote`,
    );
  }
}
counts.documents = allDocIds.size;

fs.writeFileSync('import-data.local.sql', out.join('\n') + '\n');
if (files.length)
  fs.writeFileSync('import-files.local.sh', '#!/bin/sh\nset -e\n' + files.join('\n') + '\n');
report.unshift(
  'OpenEvsys 2026 import report',
  `Backup: ${dump}`,
  '',
  'Imported:',
  ...Object.entries(counts).map(([k, v]) => `  ${k}: ${v}`),
  '',
);
for (const [t, s] of Object.entries(skippedCols))
  report.push(
    `Columns in ${t} that OpenEvsys 2026 does not have (custom fields?), not imported: ${[...s].join(', ')}`,
  );
if (users.length)
  report.push(
    '',
    'Old user accounts found. Passwords cannot be carried over (the old hashes are unsafe). Invite these people again under Admin:',
    ...users.map((u) => `  ${u}`),
  );
if (allDocIds.size && !media)
  report.push(
    '',
    'Document details were imported, but not the files. Run again with --media /path/to/old/openevsys/media to get upload commands.',
  );
report.push(
  '',
  'All imported confidential flags are kept. Imported documents are marked confidential, so only administrators see them at first. Open each one under Documents and untick Confidential to share it.',
);
fs.writeFileSync('import-report.local.txt', report.join('\n') + '\n');
console.log(report.join('\n'));
