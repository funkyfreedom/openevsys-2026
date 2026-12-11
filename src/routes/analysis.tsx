/**
 * Analysis: quick counts and a search across the database.
 *
 * - `/analysis` shows acts by type and by year, victims by sex, and events by place, as
 *   simple bar charts.
 * - `/analysis/search` finds records of one kind by words, dates and thesaurus terms, and can
 *   export the results as a CSV file (every export is written to the audit log).
 *
 * Every query here goes through `visibleClause`: counts and results only ever include records
 * the user may see. For charts that also count confidential records safely, see findings.tsx.
 */

import { C, newApp } from '../app';
import { audit, listRows, Row, visibleClause } from '../db';
import { Entity, fieldsOf, ID, LISTS } from '../model';
import { Bars, Empty } from '../ui';
import { page, vocabFor } from './common';

export const analysis = newApp();

// Runs a counting query and returns its rows.
async function counts(c: C, sql: string, params: unknown[]): Promise<Row[]> {
  return (
    await c.env.DB.prepare(sql)
      .bind(...params)
      .all<Row>()
  ).results;
}

/**
 * The overview charts. Every table in each query is filtered by the visibility rule, so
 * confidential records the user may not open are left out of the counts.
 */
analysis.get('/', async (c) => {
  const u = c.get('user')!;
  const [va, vap] = visibleClause(u, 'act', 'a');
  const [ve, vep] = visibleClause(u, 'event', 'e');
  const [vp, vpp] = visibleClause(u, 'person', 'p');
  const [vi, vip] = visibleClause(u, 'involvement', 'i');
  const byType = await counts(
    c,
    `SELECT a.type_of_act AS k, COUNT(*) AS n FROM act a WHERE ${va} GROUP BY k ORDER BY n DESC LIMIT 15`,
    vap,
  );
  const byYear = await counts(
    c,
    `SELECT substr(a.initial_date,1,4) AS k, COUNT(*) AS n FROM act a WHERE ${va} AND a.initial_date IS NOT NULL GROUP BY k ORDER BY k`,
    vap,
  );
  const bySex = await counts(
    c,
    `SELECT p.sex AS k, COUNT(DISTINCT p.person_record_number) AS n FROM act a JOIN person p ON p.person_record_number = a.victim WHERE ${va} AND ${vp} GROUP BY k ORDER BY n DESC`,
    [...vap, ...vpp],
  );
  const byGeo = await counts(
    c,
    `SELECT m.vocab AS k, COUNT(*) AS n FROM multi m JOIN event e ON e.event_record_number = m.record WHERE m.entity = 'event' AND m.field = 'geographical_term' AND ${ve} GROUP BY k ORDER BY n DESC LIMIT 15`,
    vep,
  );
  const byLocal = await counts(
    c,
    `SELECT m.vocab AS k, COUNT(*) AS n FROM multi m JOIN event e ON e.event_record_number = m.record WHERE m.entity = 'event' AND m.field = 'local_geographical_area' AND ${ve} GROUP BY k ORDER BY n DESC LIMIT 15`,
    vep,
  );
  const byPerp = await counts(
    c,
    `SELECT m.vocab AS k, COUNT(*) AS n FROM multi m JOIN involvement i ON i.involvement_record_number = m.record WHERE m.entity = 'involvement' AND m.field = 'type_of_perpetrator' AND ${vi} GROUP BY k ORDER BY n DESC LIMIT 15`,
    vip,
  );
  const vocab = vocabFor(c);
  await vocab.load([...byType, ...bySex, ...byGeo, ...byLocal, ...byPerp].map((r) => r.k));
  const lab = (rows: Row[]): [string, number][] => rows.map((r) => [vocab.label(r.k), r.n]);
  return page(
    c,
    'Analysis',
    <>
      <div class="head">
        <h1>Analysis</h1>
        <a class="btn primary" href="/analysis/search">
          Search and export
        </a>
      </div>
      <p class="muted">Counts include only records you are allowed to see.</p>
      <div class="grid2">
        <Bars title="Acts by type" data={lab(byType)} />
        <Bars title="Acts by year (start date)" data={byYear.map((r) => [r.k, r.n])} />
        <Bars title="Victims by sex" data={lab(bySex)} />
        <Bars title="Events by place (geographical term)" data={lab(byGeo)} />
        {byLocal.length > 0 && <Bars title="Events by local area" data={lab(byLocal)} />}
        <Bars title="Involvements by type of perpetrator" data={lab(byPerp)} />
      </div>
    </>,
  );
});

// The kinds of record the search page covers, the text columns it searches in, and the date it filters on.
const SEARCHABLE: Entity[] = ['event', 'act', 'person', 'intervention', 'information'];
const TEXT_COLS: Record<string, string[]> = {
  event: ['event_title', 'event_description', 'remarks'],
  act: ['exact_location', 'stated_reason', 'remarks'],
  person: ['person_name', 'other_names', 'remarks'],
  intervention: ['parties_requested', 'remarks'],
  information: ['remarks'],
};
const DATE_COL: Record<string, string> = {
  event: 'initial_date',
  act: 'initial_date',
  person: 'date_of_birth',
  intervention: 'date_of_intervention',
  information: 'date_of_source_material',
};

/**
 * Search one kind of record by words, a date range and a thesaurus term.
 *
 * The column names come from the fixed lists above, never from the address; only the values the
 * user typed are passed in, as bound parameters. With `format=csv` the results download as a
 * spreadsheet file, and the export is audited.
 */
analysis.get('/search', async (c) => {
  const u = c.get('user')!;
  const q = c.req.query();
  const e = (SEARCHABLE.includes(q.type as Entity) ? q.type : 'event') as Entity;
  const vocabFields = fieldsOf(e).filter((f) => f.type === 'vocab');
  const field = vocabFields.find((f) => f.name === q.field);
  const vocab = vocabFor(c);
  const terms = field?.list ? await vocab.list(field.list) : [];
  const run = q.run === '1';
  let rows: Row[] = [];
  if (run) {
    const where: string[] = [];
    const params: unknown[] = [];
    const text = (q.text ?? '').trim().slice(0, 200);
    if (text) {
      where.push(`(${TEXT_COLS[e].map((col) => `${col} LIKE ?`).join(' OR ')})`);
      params.push(...TEXT_COLS[e].map(() => `%${text}%`));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.from ?? '')) {
      where.push(`${DATE_COL[e]} >= ?`);
      params.push(q.from);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.to ?? '')) {
      where.push(`${DATE_COL[e]} <= ?`);
      params.push(q.to);
    }
    if (field && /^\d{1,14}$/.test(q.term ?? '')) {
      const set =
        q.narrower === '1'
          ? `WITH RECURSIVE t(v) AS (SELECT ? UNION ALL SELECT vocab_number FROM vocab JOIN t ON vocab.parent = t.v) SELECT v FROM t`
          : 'SELECT ?';
      if (field.multi)
        where.push(
          `${ID[e]} IN (SELECT record FROM multi WHERE entity = '${e}' AND field = '${field.name}' AND vocab IN (${set}))`,
        );
      else where.push(`${field.name} IN (${set})`);
      params.push(q.term);
    }
    rows = await listRows(
      c.env,
      u,
      e,
      where.length ? where.join(' AND ') : '1=1',
      params,
      `${DATE_COL[e]} DESC, created_at DESC`,
      5000,
    );
    const singleVocab = vocabFields.filter((f) => !f.multi).map((f) => f.name);
    await vocab.load(rows.flatMap((r) => singleVocab.map((k) => r[k])));
    if (q.format === 'csv') {
      const cols = [
        ID[e],
        ...fieldsOf(e)
          .filter(
            (f) =>
              !f.multi &&
              !['hidden', 'document', 'address', 'location'].includes(f.type) &&
              !f.type.startsWith('related') &&
              f.name !== ID[e],
          )
          .map((f) => f.name),
      ];
      const isVocab = new Set(singleVocab);
      // Cells starting with = + - @ are prefixed so spreadsheets do not run them as formulas.
      const cell = (v: unknown) => {
        let s = v == null ? '' : String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return `"${s.replace(/"/g, '""')}"`;
      };
      const lines = [
        cols.map(cell).join(','),
        ...rows.map((r) =>
          cols.map((k) => cell(isVocab.has(k) ? vocab.label(r[k]) : r[k])).join(','),
        ),
      ];
      await audit(c.env, u, 'export', e, undefined, `${rows.length} rows`);
      return new Response('﻿' + lines.join('\r\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="openevsys-${e}-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }
  }
  const link = (r: Row) =>
    e === 'event'
      ? `/events/${r.event_record_number}`
      : e === 'person'
        ? `/persons/${r.person_record_number}`
        : e === 'act'
          ? `/events/${r.event}/acts/${r.act_record_number}`
          : `/events/${r.event}/${e === 'intervention' ? 'interventions' : 'sources'}`;
  const label = (r: Row) =>
    e === 'event'
      ? r.event_title
      : e === 'person'
        ? r.person_name
        : e === 'act'
          ? vocab.label(r.type_of_act) || r.act_record_number
          : r[ID[e]];
  const csvHref = `/analysis/search?${new URLSearchParams({ ...q, format: 'csv' }).toString()}`;
  return page(
    c,
    'Search',
    <>
      <p class="crumbs">
        <a href="/analysis">Analysis</a>
      </p>
      <h1>Search and export</h1>
      <form method="get" action="/analysis/search" class="card form">
        <input type="hidden" name="run" value="1" />
        <div class="row2">
          <div class="field">
            <label for="type">Look for</label>
            <select id="type" name="type" data-autosubmit>
              {SEARCHABLE.map((x) => (
                <option value={x} selected={x === e}>
                  {x === 'information'
                    ? 'Sources (information)'
                    : x[0].toUpperCase() + x.slice(1) + 's'}
                </option>
              ))}
            </select>
          </div>
          <div class="field">
            <label for="text">Words</label>
            <input id="text" name="text" value={q.text ?? ''} />
          </div>
        </div>
        <div class="row2">
          <div class="field">
            <label for="from">Date from</label>
            <input id="from" type="date" name="from" value={q.from ?? ''} />
          </div>
          <div class="field">
            <label for="to">Date to</label>
            <input id="to" type="date" name="to" value={q.to ?? ''} />
          </div>
        </div>
        <div class="row2">
          <div class="field">
            <label for="field">Thesaurus field</label>
            <select id="field" name="field" data-autosubmit>
              <option value="">(none)</option>
              {vocabFields.map((f) => (
                <option value={f.name} selected={f.name === field?.name}>
                  {f.label} ({LISTS[f.list!]})
                </option>
              ))}
            </select>
          </div>
          <div class="field">
            <label for="term">Term</label>
            <select id="term" name="term" data-filter disabled={!field}>
              <option value="">(any)</option>
              {terms.map((t) => (
                <option value={t.vocab_number} selected={t.vocab_number === q.term}>
                  {'  '.repeat(Math.max(0, t.level))}
                  {t.label}
                </option>
              ))}
            </select>
            {!field && <small class="hint">Choose a thesaurus field first.</small>}
          </div>
        </div>
        <div class="field check">
          <label>
            <input type="checkbox" name="narrower" value="1" checked={q.narrower === '1' || !run} />{' '}
            Include narrower terms
          </label>
        </div>
        <div class="actions">
          <button class="primary">Search</button>
        </div>
      </form>
      {run && (
        <section>
          <div class="head">
            <h2>
              {rows.length} result{rows.length === 1 ? '' : 's'}
            </h2>
            {rows.length > 0 && (
              <a class="btn" href={csvHref}>
                Download CSV
              </a>
            )}
          </div>
          {rows.length === 0 ? (
            <Empty>Nothing matches.</Empty>
          ) : (
            <div class="tablewrap">
              <table class="list">
                <thead>
                  <tr>
                    <th>Record</th>
                    <th>Date</th>
                    <th>Number</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 500).map((r) => (
                    <tr>
                      <td>
                        <a href={link(r)}>{label(r) || '(no title)'}</a>
                      </td>
                      <td>{r[DATE_COL[e]]}</td>
                      <td>
                        <small>{r[ID[e]]}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > 500 && (
            <p class="muted">Showing the first 500. The CSV has all {rows.length}.</p>
          )}
        </section>
      )}
    </>,
  );
});
