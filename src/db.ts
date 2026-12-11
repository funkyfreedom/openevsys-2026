/**
 * The database layer: every read and write of a record goes through this file.
 *
 * That is deliberate. The two rules that keep data safe are applied here, in one place a
 * reviewer can check, instead of being repeated in every page:
 *
 * 1. **Confidentiality.** `visibleClause` adds a condition to every query so a user only
 *    ever receives records they may see. `getRow` and `listRows` always apply it.
 * 2. **No SQL injection.** Values typed by users always travel to the database as bound
 *    parameters (`?`), never pasted into the SQL text. The only names written into SQL text
 *    are table and column names from the data model, checked by `tbl` and `col`.
 *
 * The database is Cloudflare D1 (SQLite). Each kind of record has its own table named after
 * it (`event`, `act`, `person`...). Fields that can hold several thesaurus terms are stored
 * in one shared table, `multi`, with one row per term.
 */

import { columnsOf, ENTITIES, Entity, fieldsOf, ID, newId } from './model';

/**
 * What the app is given by Cloudflare (see `wrangler.jsonc`):
 *
 * - `DB`: the D1 database
 * - `DOCS`: the R2 bucket holding uploaded documents
 * - `ASSETS`: the static files in `public/` (styles, scripts, icon)
 * - `SETUP_TOKEN`: a secret needed once, to create the first administrator
 */
export type Env = { DB: D1Database; DOCS: R2Bucket; ASSETS: Fetcher; SETUP_TOKEN?: string };
/**
 * A signed-in user, as loaded by the session middleware in `index.tsx`.
 *
 * Roles: an `admin` sees everything and manages users; an `editor` enters and changes records; a
 * `viewer` can only read. `must_change_pw` is set on new accounts so the password the
 * administrator handed over is replaced at first sign-in.
 */
export type User = {
  username: string;
  full_name: string | null;
  role: 'admin' | 'editor' | 'viewer';
  lang: string;
  totp_secret: string | null;
  must_change_pw: number;
};
// A database row: column name to value.
export type Row = Record<string, any>;

/**
 * Guards for the table and column names written into SQL text.
 *
 * SQL lets you send values separately (`?`), but not the names of tables and columns. So
 * the few names that do go into SQL text must come from the data model, and these two
 * functions refuse anything else. If a bug ever tried to use a name from a request, the
 * query would fail instead of running.
 */
export function tbl(e: Entity): Entity {
  if (!(ENTITIES as string[]).includes(e)) throw new Error('Unknown table');
  return e;
}
export function col(e: Entity, name: string): string {
  if (name !== ID[e] && !columnsOf(e).includes(name)) throw new Error('Unknown column');
  return name;
}

// Role checks used across the app.
export const isAdmin = (u: User) => u.role === 'admin';
/**
 * The shared public demo account. Its role is `viewer` (read-only), and `routes/account.tsx`
 * refuses any change to its password or sign-in settings, so it keeps working for everyone.
 */
export const DEMO_USER = 'demo';
export const isDemo = (u: User | null) => u?.username === DEMO_USER;
export const canEdit = (u: User) => u.role === 'admin' || u.role === 'editor';

/**
 * The SQL condition that limits a query to the records this user may see.
 *
 * A record marked confidential (`confidentiality = 'y'`) is visible only to:
 * - administrators,
 * - the person who created it,
 * - users an administrator gave access to (rows in the `record_access` table).
 * Every other record is visible to every signed-in user.
 *
 * Returns the condition and its parameters, to be added to a query's WHERE clause and
 * parameter list. `alias` is the name the query gives the table (for example `a` in
 * `FROM act a`).
 */
export function visibleClause(u: User, e: Entity, alias: string = e): [string, unknown[]] {
  if (isAdmin(u)) return ['1=1', []];
  const hasConf = fieldsOf(e).some((f) => f.name === 'confidentiality');
  if (!hasConf) return ['1=1', []];
  return [
    `(COALESCE(${alias}.confidentiality,'n') <> 'y' OR ${alias}.created_by = ? OR EXISTS (SELECT 1 FROM record_access ra WHERE ra.entity = ? AND ra.record = ${alias}.${ID[e]} AND ra.username = ?))`,
    [u.username, e, u.username],
  ];
}

/**
 * Loads one record by its number, or null if it does not exist or this user may not see it. Pages
 * show "not found" in both cases, so a hidden record's existence is not revealed.
 */
export async function getRow(env: Env, u: User, e: Entity, id: string): Promise<Row | null> {
  const [vis, vp] = visibleClause(u, e);
  return env.DB.prepare(`SELECT * FROM ${tbl(e)} WHERE ${ID[e]} = ? AND ${vis}`)
    .bind(id, ...vp)
    .first<Row>();
}

/**
 * Loads the records of one kind that match `where`, limited to what this user may see.
 *
 * `where` and `order` are SQL written by the calling code (never text from a user); the values
 * they refer to are passed separately in `params`. At most 5,000 rows are returned.
 */
export async function listRows(
  env: Env,
  u: User,
  e: Entity,
  where = '1=1',
  params: unknown[] = [],
  order = 'created_at DESC',
  limit = 500,
): Promise<Row[]> {
  const [vis, vp] = visibleClause(u, e);
  const r = await env.DB.prepare(
    `SELECT * FROM ${tbl(e)} WHERE (${where}) AND ${vis} ORDER BY ${order} LIMIT ${Math.min(limit, 5000)}`,
  )
    .bind(...params, ...vp)
    .all<Row>();
  return r.results;
}

/**
 * The multi-value thesaurus terms of one record, grouped by field: `{ rights_affected: ['1001',
 * '1002'] }`.
 */
export async function getMulti(env: Env, e: Entity, id: string): Promise<Record<string, string[]>> {
  const r = await env.DB.prepare('SELECT field, vocab FROM multi WHERE entity = ? AND record = ?')
    .bind(e, id)
    .all<Row>();
  const out: Record<string, string[]> = {};
  for (const m of r.results) (out[m.field] ??= []).push(m.vocab);
  return out;
}

/**
 * Turns a submitted form into a clean record, ready for `saveRow`.
 *
 * Only fields defined in the data model are read; anything else in the form is ignored, so a
 * crafted request cannot set other columns. Each value is checked for its type: dates must be
 * YYYY-MM-DD, thesaurus terms must be term numbers, coordinates must be on the globe, and text
 * is trimmed and capped at 20,000 characters. Invalid values become empty.
 *
 * Returns `values` (one per column) and `multi` (lists of terms for multi-value fields).
 */
export function readForm(e: Entity, form: FormData) {
  const values: Row = {};
  const multi: Record<string, string[]> = {};
  for (const f of fieldsOf(e)) {
    if (
      f.type === 'hidden' ||
      f.type === 'document' ||
      f.type === 'address' ||
      f.type.startsWith('related')
    )
      continue;
    if (f.multi) {
      multi[f.name] = form
        .getAll(f.name)
        .map(String)
        .filter((v) => /^\d{1,14}$/.test(v));
      continue;
    }
    if (f.type === 'location') {
      for (const k of ['latitude', 'longitude']) {
        const n = parseFloat(String(form.get(`${f.name}_${k}`) ?? ''));
        values[`${f.name}_${k}`] =
          Number.isFinite(n) && Math.abs(n) <= (k === 'latitude' ? 90 : 180) ? n : null;
      }
      continue;
    }
    if (f.type === 'radio' || f.type === 'checkbox') {
      values[f.name] = form.getAll(f.name).map(String).includes('y') ? 'y' : 'n';
      continue;
    }
    const raw = form.get(f.name);
    let v = raw == null ? null : String(raw).trim().slice(0, 20000);
    if (v === '') v = null;
    if (v && f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) v = null;
    if (v && f.type === 'vocab' && !/^\d{1,14}$/.test(v)) v = null;
    values[f.name] = v;
  }
  return { values, multi };
}

/**
 * Adds a line to the audit log: who did what, to which record, and from where. Administrators read
 * it under Admin > Audit log.
 */
export async function audit(
  env: Env,
  u: User | null,
  action: string,
  entity?: string,
  record?: string,
  detail?: string,
  ip?: string,
) {
  await env.DB.prepare(
    'INSERT INTO audit_log (username, action, entity, record, detail, ip) VALUES (?,?,?,?,?,?)',
  )
    .bind(u?.username ?? null, action, entity ?? null, record ?? null, detail ?? null, ip ?? null)
    .run();
}

/**
 * Creates or updates one record, its multi-value terms and an audit log line.
 *
 * Everything goes to the database as one batch, which D1 runs as a single transaction: either
 * all of it is saved or none of it is. `links` holds the fields that connect records (the
 * event of an act, the victim...), which the calling route sets itself rather than reading
 * them from the form. Returns the record number (a new one when `id` is null).
 */
export async function saveRow(
  env: Env,
  u: User,
  e: Entity,
  id: string | null,
  values: Row,
  multi: Record<string, string[]>,
  links: Row = {},
): Promise<string> {
  const cols = new Set(columnsOf(e));
  const today = new Date().toISOString().slice(0, 10);
  const data: Row = {};
  for (const [k, v] of Object.entries({ ...values, ...links })) if (cols.has(k)) data[k] = v;
  if (cols.has('date_updated')) data.date_updated = today;
  if (cols.has('updated_by')) data.updated_by = u.username;
  const stmts: D1PreparedStatement[] = [];
  const isNew = !id;
  const recId = id ?? newId(e);
  if (isNew) {
    if (cols.has('date_of_entry')) data.date_of_entry = today;
    if (cols.has('entered_by')) data.entered_by = u.username;
    const keys = Object.keys(data);
    stmts.push(
      env.DB.prepare(
        `INSERT INTO ${tbl(e)} (${ID[e]}, created_by${keys.map((k) => ', ' + col(e, k)).join('')}) VALUES (?, ?${keys.map(() => ', ?').join('')})`,
      ).bind(recId, u.username, ...keys.map((k) => data[k])),
    );
  } else {
    const keys = Object.keys(data);
    if (keys.length)
      stmts.push(
        env.DB.prepare(
          `UPDATE ${tbl(e)} SET ${keys.map((k) => `${col(e, k)} = ?`).join(', ')} WHERE ${ID[e]} = ?`,
        ).bind(...keys.map((k) => data[k]), recId),
      );
  }
  for (const [field, vals] of Object.entries(multi)) {
    stmts.push(
      env.DB.prepare('DELETE FROM multi WHERE entity = ? AND record = ? AND field = ?').bind(
        e,
        recId,
        field,
      ),
    );
    for (const v of new Set(vals))
      stmts.push(
        env.DB.prepare('INSERT INTO multi (entity, record, field, vocab) VALUES (?,?,?,?)').bind(
          e,
          recId,
          field,
          v,
        ),
      );
  }
  stmts.push(
    env.DB.prepare(
      'INSERT INTO audit_log (username, action, entity, record) VALUES (?,?,?,?)',
    ).bind(u.username, isNew ? 'create' : 'update', e, recId),
  );
  await env.DB.batch(stmts);
  return recId;
}

/**
 * Deletes a record together with everything that only makes sense with it, in one transaction.
 *
 * - Deleting an **event** removes its acts (with their details and perpetrators), sources,
 *   interventions and chain-of-events links. The people stay: they may appear in other events.
 * - Deleting an **act** removes its details and perpetrator links.
 * - Deleting a **person** removes the acts where they are the victim, their roles as
 *   perpetrator, source or intervening party, and their biography and addresses.
 *
 * Links to documents and access grants go too. The documents themselves are kept.
 */
export async function deleteRow(env: Env, u: User, e: Entity, id: string) {
  const s: D1PreparedStatement[] = [];
  const del = (ent: string, where: string, ...p: unknown[]) =>
    s.push(env.DB.prepare(`DELETE FROM ${ent} WHERE ${where}`).bind(...p));
  const delMulti = (ent: string, sub: string, ...p: unknown[]) =>
    s.push(
      env.DB.prepare(`DELETE FROM multi WHERE entity = '${ent}' AND record IN (${sub})`).bind(...p),
    );
  if (e === 'event') {
    for (const ad of ['arrest', 'killing', 'torture', 'destruction']) {
      delMulti(ad, `SELECT act_record_number FROM act WHERE event = ?`, id);
      del(ad, `${ad}_record_number IN (SELECT act_record_number FROM act WHERE event = ?)`, id);
    }
    delMulti(
      'involvement',
      'SELECT involvement_record_number FROM involvement WHERE event = ?',
      id,
    );
    del('involvement', 'event = ?', id);
    delMulti('act', 'SELECT act_record_number FROM act WHERE event = ?', id);
    del('act', 'event = ?', id);
    for (const [ent, col] of [
      ['information', 'event'],
      ['intervention', 'event'],
      ['chain_of_events', 'event'],
      ['chain_of_events', 'related_event'],
    ]) {
      delMulti(ent, `SELECT ${ent}_record_number FROM ${ent} WHERE ${col} = ?`, id);
      del(ent, `${col} = ?`, id);
    }
  }
  if (e === 'act') {
    for (const ad of ['arrest', 'killing', 'torture', 'destruction']) {
      del('multi', 'entity = ? AND record = ?', ad, id);
      del(ad, `${ad}_record_number = ?`, id);
    }
    delMulti('involvement', 'SELECT involvement_record_number FROM involvement WHERE act = ?', id);
    del('involvement', 'act = ?', id);
  }
  if (e === 'person') {
    for (const [ent, col] of [
      ['act', 'victim'],
      ['involvement', 'perpetrator'],
      ['information', 'source'],
      ['information', 'related_person'],
      ['intervention', 'intervening_party'],
      ['intervention', 'victim'],
      ['biographic_details', 'person'],
      ['biographic_details', 'related_person'],
      ['address', 'person'],
    ]) {
      if (ent === 'act') {
        for (const ad of ['arrest', 'killing', 'torture', 'destruction'])
          del(
            ad,
            `${ad}_record_number IN (SELECT act_record_number FROM act WHERE victim = ?)`,
            id,
          );
        del('involvement', 'act IN (SELECT act_record_number FROM act WHERE victim = ?)', id);
      }
      delMulti(ent, `SELECT ${ent}_record_number FROM ${ent} WHERE ${col} = ?`, id);
      del(ent, `${col} = ?`, id);
    }
  }
  del('multi', 'entity = ? AND record = ?', e, id);
  del('doc_link', 'entity = ? AND record = ?', e, id);
  del('record_access', 'entity = ? AND record = ?', e, id);
  del(e, `${ID[e]} = ?`, id);
  s.push(
    env.DB.prepare(
      'INSERT INTO audit_log (username, action, entity, record) VALUES (?,?,?,?)',
    ).bind(u.username, 'delete', e, id),
  );
  await env.DB.batch(s);
}

// ---- Thesauri ----
/**
 * One term of a HURIDOCS micro-thesaurus. `level` and `parent` give its place in the hierarchy
 * (for example "Torture" under "Violations of physical integrity").
 */
export type Term = {
  vocab_number: string;
  label: string;
  level: number;
  parent: string | null;
  huri_code: string | null;
};
/**
 * Looks up thesaurus terms and their labels in the user's language.
 *
 * Records store term numbers, not words, so the same record reads in English, French or Spanish.
 * One `Vocab` is made per request; it remembers what it has loaded, and `load()` fetches many
 * labels in one query instead of one query per term.
 */
export class Vocab {
  private cache = new Map<number, Term[]>();
  private labels = new Map<string, string>();
  constructor(
    private env: Env,
    private lang: string,
  ) {}
  // The label column for the user's language, falling back to English where a translation is missing.
  private col() {
    return this.lang === 'fr' ? 'COALESCE(fr, en)' : this.lang === 'es' ? 'COALESCE(es, en)' : 'en';
  }
  // All visible terms of one thesaurus, in their published order (for a drop-down list).
  async list(code: number): Promise<Term[]> {
    if (!this.cache.has(code)) {
      const r = await this.env.DB.prepare(
        `SELECT vocab_number, ${this.col()} AS label, level, parent, huri_code FROM vocab WHERE list_code = ? AND visible = 1 ORDER BY huri_code, term_order`,
      )
        .bind(code)
        .all<Term>();
      this.cache.set(code, r.results);
      for (const t of r.results) this.labels.set(t.vocab_number, t.label);
    }
    return this.cache.get(code)!;
  }
  /**
   * Loads the labels of many terms at once. Asks in chunks of 90 to stay under SQLite's
   * limit on the number of parameters in one query.
   */
  async load(nums: (string | null | undefined)[]) {
    const want = [...new Set(nums.filter((n): n is string => !!n && !this.labels.has(n)))];
    for (let i = 0; i < want.length; i += 90) {
      const chunk = want.slice(i, i + 90);
      const r = await this.env.DB.prepare(
        `SELECT vocab_number, ${this.col()} AS label FROM vocab WHERE vocab_number IN (${chunk.map(() => '?').join(',')})`,
      )
        .bind(...chunk)
        .all<Term>();
      for (const t of r.results) this.labels.set(t.vocab_number, t.label);
    }
  }
  // The label of a term already loaded, or the number itself if it is unknown.
  label(n: string | null | undefined): string {
    return n ? (this.labels.get(n) ?? n) : '';
  }
}

/**
 * Every thesaurus term number used in some rows and their multi-value fields, so a page can
 * load all the labels it needs with a single `Vocab.load()`.
 */
export function vocabNumbers(
  e: Entity,
  rows: Row[],
  multi: Record<string, string[]>[] = [],
): string[] {
  const vf = fieldsOf(e)
    .filter((f) => f.type === 'vocab' && !f.multi)
    .map((f) => f.name);
  const out: string[] = [];
  for (const r of rows) for (const f of vf) if (r[f]) out.push(r[f]);
  for (const m of multi) for (const v of Object.values(m)) out.push(...v);
  return out;
}

// Re-exported so routes can import everything about records from one place.
export { ID, newId };
