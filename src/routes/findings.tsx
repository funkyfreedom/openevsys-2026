import type { Child, FC } from 'hono/jsx';
import { back, C, ctx, newApp } from '../app';
import { audit, isAdmin, listRows, Row, User, visibleClause } from '../db';
import { Entity } from '../model';
import { Csrf, Empty, fmtDate } from '../ui';
import { denied, page, vocabFor } from './common';

/**
 * Findings: each conclusion of a report or commission, shown next to fixed charts built from
 * the cases in the database, so a reader can see what the conclusion rests on.
 *
 * The confidentiality rule. A commission's conclusions rest on all its cases, confidential
 * ones included, so the charts count every record. But a small number can identify someone:
 * "1 woman tortured in this village in 1999". So each number is counted twice (see `tally`):
 *
 *   - if the viewer may open every record behind it, the exact number is shown;
 *   - if not, and the number is below 3, it is shown as "<3" (or "fewer than 3").
 *
 * Lists of cases only ever show records the viewer may open. Administrators see everything.
 *
 * The charts are fixed in code, so an administrator chooses which charts go with a finding
 * but cannot write a query. That keeps the page safe and the numbers reproducible.
 */
export const findings = newApp();

export const FINDINGS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS findings (
    id INTEGER PRIMARY KEY AUTOINCREMENT, position INTEGER NOT NULL DEFAULT 0,
    question TEXT NOT NULL, finding TEXT, source TEXT, reference TEXT, charts TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), updated_by TEXT)`,
  `CREATE TABLE IF NOT EXISTS periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT, label TEXT NOT NULL,
    start_date TEXT NOT NULL, end_date TEXT NOT NULL, note TEXT)`,
];

// The charts an administrator can attach to a finding, in the order they are offered.
const CHARTS: [string, string][] = [
  ['perp_act', 'Who did what: perpetrator against type of act'],
  ['acts', 'Acts by type'],
  ['victim_sex_act', 'To whom: victims by sex and type of act'],
  ['timeline', 'When: acts by year, with periods'],
  ['area', 'Where: events by local area'],
  ['methods', 'How: methods of violence'],
  ['outcome', 'What became of the victims'],
  ['chains', 'Linked events: chains of events'],
  ['sources', 'What the findings rest on: sources'],
  ['gaps', 'What is not recorded'],
];
const CHART_KEYS = new Set(CHARTS.map(([k]) => k));
// The key used in links for "not recorded", so gaps can be listed too.
const NONE = '_';
// Shown under every chart, so nobody reads case counts as prevalence.
const CAVEAT =
  'These are counts of the cases documented in this database. They show patterns in what was recorded, not how often things happened overall.';

// One number in a chart, counted twice: over all records, and over those the viewer may open.
type Cell = { all: number; vis: number };
type VisFn = (e: Entity, alias: string) => [string, unknown[]];

/** Run one counting query twice: over all records, and over the records this user may open. */
async function tally(c: C, build: (vis: VisFn) => [string, unknown[]]): Promise<Map<string, Cell>> {
  const u = c.get('user')!;
  const out = new Map<string, Cell>();
  const run = async (vis: VisFn, slot: keyof Cell) => {
    const [sql, params] = build(vis);
    const r = await c.env.DB.prepare(sql)
      .bind(...params)
      .all<Row>();
    for (const row of r.results) {
      const key = `${row.k ?? ''}|${row.k2 ?? ''}`;
      const cell = out.get(key) ?? { all: 0, vis: 0 };
      cell[slot] += Number(row.n) || 0;
      out.set(key, cell);
    }
  };
  await run(() => ['1=1', []], 'all');
  if (isAdmin(u)) {
    for (const cell of out.values()) cell.vis = cell.all;
  } else await run((e, alias) => visibleClause(u, e, alias), 'vis');
  return out;
}

/** The number to print: exact, unless it rests on fewer than 3 records this user cannot open. */
const shown = (x: Cell) => (x.all !== x.vis && x.all < 3 ? '<3' : String(x.all));
// The same rule, in words, for sentences and screen readers.
const shownLong = (x: Cell) => (x.all !== x.vis && x.all < 3 ? 'fewer than 3' : String(x.all));

// The address of the list of cases behind a number, with its filters.
function casesHref(f: Record<string, string | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined) p.set(k, v || NONE);
  return `/findings/cases?${p.toString()}`;
}

// ---------- chart pieces ----------

// A titled chart with its note and the caveat.
const Figure: FC<{ title: string; note?: Child; children?: Child }> = ({
  title,
  note,
  children,
}) => (
  <figure class="card chart">
    <figcaption>{title}</figcaption>
    {children}
    {note && <p class="chartnote">{note}</p>}
  </figure>
);

type BarItem = { label: string; cell: Cell; href?: string };
// Horizontal bars where each bar links to the cases behind it.
const LinkedBars: FC<{ items: BarItem[]; unit?: string }> = ({ items, unit }) => {
  if (items.length === 0) return <p class="muted">No data yet.</p>;
  const max = Math.max(1, ...items.map((i) => i.cell.all));
  return (
    <table class="lbars">
      <tbody>
        {items.map((i) => {
          const w = Math.max(
            1,
            Math.round(((shown(i.cell) === '<3' ? 2 : i.cell.all) / max) * 100),
          );
          return (
            <tr>
              <th scope="row">{i.href ? <a href={i.href}>{i.label}</a> : i.label}</th>
              <td>
                <svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
                  <rect x="0" y="0" height="8" width={w} rx="1.5" />
                </svg>
                <span class="n">
                  {shown(i.cell)}
                  {unit ? <span class="sr"> {unit}</span> : ''}
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};

type MatrixProps = {
  rows: [string, string][];
  cols: [string, string][];
  cells: Map<string, Cell>;
  href: (r: string, k: string) => string;
  corner: string;
  totals?: Map<string, Cell>;
  totalLabel?: string;
};
/**
 * A cross-table (for example perpetrator by kind of act) shaded by size. Each cell links to its
 * cases. Written as a real table so screen readers read row and column headings.
 */
const Matrix: FC<MatrixProps> = ({ rows, cols, cells, href, corner, totals, totalLabel }) => {
  const max = Math.max(1, ...[...cells.values()].map((x) => x.all));
  return (
    <div class="tablewrap matrixwrap">
      <table class="matrix">
        <thead>
          <tr>
            <th scope="col">{corner}</th>
            {cols.map(([, l]) => (
              <th scope="col">{l}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([rk, rl]) => (
            <tr>
              <th scope="row">{rl}</th>
              {cols.map(([ck]) => {
                const x = cells.get(`${rk}|${ck}`);
                if (!x || x.all === 0)
                  return (
                    <td class="h0">
                      <span class="sr">0</span>
                    </td>
                  );
                const level = Math.min(5, Math.max(1, Math.ceil((x.all / max) * 5)));
                return (
                  <td class={`h${level}`}>
                    <a href={href(rk, ck)}>{shown(x)}</a>
                  </td>
                );
              })}
            </tr>
          ))}
          {totals && (
            <tr class="totals">
              <th scope="row">{totalLabel}</th>
              {cols.map(([ck]) => {
                const t = totals.get(ck);
                return <td>{t ? shown(t) : '0'}</td>;
              })}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
};

// ---------- the charts ----------

// What every chart function receives: the request, thesaurus labels and the report's periods.
type Ctx2 = { c: C; vocab: ReturnType<typeof vocabFor>; periods: Row[] };
const lab = (vocab: Ctx2['vocab'], k: string) => (k ? vocab.label(k) : '(not recorded)');

// Acts by type.
async function chartActs({ c, vocab }: Ctx2) {
  const t = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    return [`SELECT a.type_of_act AS k, COUNT(*) AS n FROM act a WHERE ${va} GROUP BY k`, vp];
  });
  const items = [...t]
    .map(([key, cell]) => ({ k: key.split('|')[0], cell }))
    .sort((a, b) => b.cell.all - a.cell.all);
  await vocab.load(items.map((i) => i.k));
  return (
    <Figure title="Acts by type">
      <LinkedBars
        items={items.map((i) => ({
          label: lab(vocab, i.k),
          cell: i.cell,
          href: casesHref({ act: i.k }),
        }))}
        unit="acts"
      />
    </Figure>
  );
}

/**
 * Who did what: type of perpetrator (from each involvement) against kind of act. Each cell counts
 * acts; an act with more than one kind of perpetrator is counted under each, and the note under
 * the chart says so.
 */
async function chartPerpAct({ c, vocab }: Ctx2) {
  const perpJoin = `LEFT JOIN multi m ON m.entity = 'involvement' AND m.record = i.involvement_record_number AND m.field = 'type_of_perpetrator'`;
  const cells = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    const [vi, vip] = vis('involvement', 'i');
    return [
      `SELECT a.type_of_act AS k, m.vocab AS k2, COUNT(DISTINCT a.act_record_number) AS n FROM involvement i JOIN act a ON a.act_record_number = i.act ${perpJoin} WHERE ${va} AND ${vi} GROUP BY k, k2`,
      [...vp, ...vip],
    ];
  });
  const totals = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    const [vi, vip] = vis('involvement', 'i');
    return [
      `SELECT m.vocab AS k, COUNT(DISTINCT a.act_record_number) AS n FROM involvement i JOIN act a ON a.act_record_number = i.act ${perpJoin} WHERE ${va} AND ${vi} GROUP BY k`,
      [...vp, ...vip],
    ];
  });
  const noPerp = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    return [
      `SELECT 'x' AS k, COUNT(*) AS n FROM act a WHERE ${va} AND NOT EXISTS (SELECT 1 FROM involvement i WHERE i.act = a.act_record_number)`,
      vp,
    ];
  });
  const colTotals = new Map<string, Cell>();
  for (const [key, cell] of totals) colTotals.set(key.split('|')[0], cell);
  const cols = [...colTotals].sort((a, b) => b[1].all - a[1].all).map(([k]) => k);
  const rowSum = new Map<string, number>();
  for (const [key, cell] of cells) {
    const r = key.split('|')[0];
    rowSum.set(r, (rowSum.get(r) ?? 0) + cell.all);
  }
  const rows = [...rowSum].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  await vocab.load([...rows, ...cols]);
  const sumCols = [...colTotals.values()].reduce((s, x) => s + x.all, 0);
  const share = cols
    .map(
      (k) =>
        `${lab(vocab, k)} ${sumCols ? Math.round((colTotals.get(k)!.all / sumCols) * 100) : 0}%`,
    )
    .join(', ');
  const np = noPerp.get('x|');
  return (
    <Figure
      title="Who did what: type of perpetrator against type of act"
      note={
        <>
          Each number counts acts. An act with more than one kind of perpetrator is counted in each
          column. Click a number to see the cases.
          {sumCols > 0 && <> Share of perpetrator links: {share}.</>}
          {np && np.all > 0 && <> {shownLong(np)} acts have no perpetrator recorded.</>}
        </>
      }
    >
      {rows.length === 0 ? (
        <p class="muted">No perpetrators recorded yet.</p>
      ) : (
        <Matrix
          corner="Type of act"
          rows={rows.map((k) => [k, lab(vocab, k)])}
          cols={cols.map((k) => [k, lab(vocab, k)])}
          cells={cells}
          href={(r, k) => casesHref({ act: r, perp: k })}
          totals={colTotals}
          totalLabel="All acts"
        />
      )}
    </Figure>
  );
}

// To whom: victims' sex against kinds of act.
async function chartVictimSex({ c, vocab }: Ctx2) {
  const cells = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    return [
      `SELECT a.type_of_act AS k, p.sex AS k2, COUNT(*) AS n FROM act a LEFT JOIN person p ON p.person_record_number = a.victim WHERE ${va} GROUP BY k, k2`,
      vp,
    ];
  });
  const colSum = new Map<string, Cell>();
  const rowSum = new Map<string, number>();
  for (const [key, cell] of cells) {
    const [r, k] = key.split('|');
    const t = colSum.get(k) ?? { all: 0, vis: 0 };
    t.all += cell.all;
    t.vis += cell.vis;
    colSum.set(k, t);
    rowSum.set(r, (rowSum.get(r) ?? 0) + cell.all);
  }
  const cols = [...colSum].sort((a, b) => b[1].all - a[1].all).map(([k]) => k);
  const rows = [...rowSum].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  await vocab.load([...rows, ...cols]);
  const ages = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    return [
      `SELECT 'x' AS k, SUM(CASE WHEN COALESCE(a.age_at_time_of_victimisation,'') <> '' THEN 1 ELSE 0 END) AS n FROM act a WHERE ${va}`,
      vp,
    ];
  });
  const total = [...colSum.values()].reduce((s, x) => s + x.all, 0);
  return (
    <Figure
      title="To whom: victims by sex and type of act"
      note={
        <>
          Each number counts acts, so one person who suffered several acts is counted once per act.
          Age at the time is recorded for {shownLong(ages.get('x|') ?? { all: 0, vis: 0 })} of{' '}
          {total} acts, too few to chart yet.
        </>
      }
    >
      {rows.length === 0 ? (
        <p class="muted">No data yet.</p>
      ) : (
        <Matrix
          corner="Type of act"
          rows={rows.map((k) => [k, lab(vocab, k)])}
          cols={cols.map((k) => [k, lab(vocab, k)])}
          cells={cells}
          href={(r, k) => casesHref({ act: r, sex: k })}
          totals={colSum}
          totalLabel="All acts"
        />
      )}
    </Figure>
  );
}

/**
 * When: acts per year, drawn as an SVG timeline with the report's periods shaded behind the bars,
 * so a reader can see whether violence rose in a given period.
 */
async function chartTimeline({ c, periods }: Ctx2) {
  const t = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    return [
      `SELECT substr(a.initial_date,1,4) AS k, COUNT(*) AS n FROM act a WHERE ${va} AND a.initial_date GLOB '[0-9][0-9][0-9][0-9]*' GROUP BY k`,
      vp,
    ];
  });
  const undated = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    return [
      `SELECT 'x' AS k, COUNT(*) AS n FROM act a WHERE ${va} AND NOT (COALESCE(a.initial_date,'') GLOB '[0-9][0-9][0-9][0-9]*')`,
      vp,
    ];
  });
  const years = new Map<number, Cell>();
  for (const [key, cell] of t) years.set(Number(key.split('|')[0]), cell);
  if (years.size === 0)
    return (
      <Figure title="When: acts by year">
        <p class="muted">No dated acts yet.</p>
      </Figure>
    );
  const pYears = periods
    .flatMap((p) => [
      Number(String(p.start_date).slice(0, 4)),
      Number(String(p.end_date).slice(0, 4)),
    ])
    .filter((y) => y > 0);
  const lo = Math.min(
    ...years.keys(),
    ...pYears.filter((y) => y >= Math.min(...years.keys()) - 15),
  );
  const hi = Math.max(...years.keys(), ...pYears.filter((y) => y <= Math.max(...years.keys()) + 5));
  const span = hi - lo + 1;
  const W = 720,
    H = 250,
    L = 34,
    R = 8,
    T = 52,
    B = 30;
  const bw = (W - L - R) / span;
  const max = Math.max(1, ...[...years.values()].map((x) => x.all));
  const x = (y: number) => L + (y - lo) * bw;
  const yy = (n: number) => T + (H - T - B) * (1 - n / max);
  const fracYear = (d: string) => {
    const [Y, M, D] = d.split('-').map(Number);
    return Y + ((M || 1) - 1) / 12 + ((D || 1) - 1) / 365;
  };
  const periodCounts = await Promise.all(
    periods.map((p) =>
      tally(c, (vis) => {
        const [va, vp] = vis('act', 'a');
        return [
          `SELECT 'x' AS k, COUNT(*) AS n FROM act a WHERE ${va} AND a.initial_date >= ? AND a.initial_date < ?`,
          [...vp, p.start_date, p.end_date],
        ];
      }),
    ),
  );
  const step = span > 30 ? 5 : span > 12 ? 2 : 1;
  return (
    <Figure
      title="When: acts by year, with the periods of the conflict"
      note={
        <>
          Bars show acts by the year they began. Shaded bands are the periods set by an
          administrator. Click a bar to see that year's cases.
          {(undated.get('x|')?.all ?? 0) > 0 && (
            <> {shownLong(undated.get('x|')!)} acts have no date and are not shown.</>
          )}
        </>
      }
    >
      <svg class="timeline" viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="tl-title">
        <title id="tl-title">
          Acts per year from {lo} to {hi}
        </title>
        {periods.map((p, i) => {
          const a = Math.max(lo, fracYear(p.start_date)),
            b = Math.min(hi + 1, fracYear(p.end_date));
          if (b <= a) return null;
          return (
            <g>
              <rect
                class={`band b${i % 4}`}
                x={x(a)}
                y={4}
                width={(b - a) * bw}
                height={H - B - 4}
              />
              <text class="bandlabel" x={x(a) + 3} y={18}>
                {p.label}
              </text>
            </g>
          );
        })}
        <line class="axis" x1={L} y1={H - B} x2={W - R} y2={H - B} />
        <text class="tick" x={L - 6} y={T + 4} text-anchor="end">
          {max}
        </text>
        <text class="tick" x={L - 6} y={H - B} text-anchor="end">
          0
        </text>
        {Array.from({ length: span }, (_, i) => lo + i).map((y) => {
          const cell = years.get(y);
          return (
            <g>
              {cell && cell.all > 0 && (
                <a
                  href={casesHref({ year: String(y) })}
                  aria-label={`${y}: ${shownLong(cell)} acts`}
                >
                  <rect
                    class="yb"
                    x={x(y) + bw * 0.12}
                    y={yy(cell.all)}
                    width={bw * 0.76}
                    height={H - B - yy(cell.all)}
                    rx="1.5"
                  />
                  {bw > 14 && (
                    <text class="val" x={x(y) + bw / 2} y={yy(cell.all) - 3} text-anchor="middle">
                      {shown(cell)}
                    </text>
                  )}
                </a>
              )}
              {(y - lo) % step === 0 && (
                <text class="tick" x={x(y) + bw / 2} y={H - B + 16} text-anchor="middle">
                  {y}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <details class="astable">
        <summary>Show as a table</summary>
        <table class="list">
          <thead>
            <tr>
              <th>Year</th>
              <th>Acts</th>
            </tr>
          </thead>
          <tbody>
            {[...years]
              .sort((a, b) => a[0] - b[0])
              .map(([y, cell]) => (
                <tr>
                  <td>
                    <a href={casesHref({ year: String(y) })}>{y}</a>
                  </td>
                  <td>{shown(cell)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
      {periods.length > 0 && (
        <div class="tablewrap">
          <table class="list">
            <thead>
              <tr>
                <th>Period</th>
                <th>Dates</th>
                <th>Acts in this database</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p, i) => {
                const cell = periodCounts[i].get('x|') ?? { all: 0, vis: 0 };
                return (
                  <tr>
                    <td>{p.label}</td>
                    <td>
                      {niceDate(p.start_date)} to {niceDate(p.end_date)}
                    </td>
                    <td>
                      {cell.all ? (
                        <a href={casesHref({ from: p.start_date, to: p.end_date })}>
                          {shown(cell)}
                        </a>
                      ) : (
                        '0'
                      )}
                    </td>
                    <td>{p.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Figure>
  );
}

// Where: events by local area.
async function chartArea({ c, vocab }: Ctx2) {
  const t = await tally(c, (vis) => {
    const [ve, vp] = vis('event', 'e');
    return [
      `SELECT m.vocab AS k, COUNT(DISTINCT e.event_record_number) AS n FROM event e LEFT JOIN multi m ON m.entity = 'event' AND m.record = e.event_record_number AND m.field = 'local_geographical_area' WHERE ${ve} GROUP BY k`,
      vp,
    ];
  });
  const items = [...t]
    .map(([key, cell]) => ({ k: key.split('|')[0], cell }))
    .sort((a, b) => (a.k ? 0 : 1) - (b.k ? 0 : 1) || b.cell.all - a.cell.all);
  await vocab.load(items.map((i) => i.k));
  return (
    <Figure
      title="Where: events by local area"
      note="Counts events. Click an area to list its events. A map needs the area boundaries, which can be added later."
    >
      <LinkedBars
        items={items.map((i) => ({
          label: lab(vocab, i.k),
          cell: i.cell,
          href: i.k
            ? `/analysis/search?run=1&type=event&field=local_geographical_area&term=${i.k}&narrower=1`
            : undefined,
        }))}
        unit="events"
      />
    </Figure>
  );
}

// How: methods of violence recorded on acts.
async function chartMethods({ c, vocab }: Ctx2) {
  const t = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    return [
      `SELECT m.vocab AS k, COUNT(DISTINCT a.act_record_number) AS n FROM multi m JOIN act a ON a.act_record_number = m.record WHERE m.entity = 'act' AND m.field = 'method_of_violence' AND ${va} GROUP BY k`,
      vp,
    ];
  });
  const items = [...t]
    .map(([key, cell]) => ({ k: key.split('|')[0], cell }))
    .sort((a, b) => b.cell.all - a.cell.all)
    .slice(0, 20);
  await vocab.load(items.map((i) => i.k));
  return (
    <Figure
      title="How: methods of violence"
      note="Counts acts. One act can involve several methods. The same methods recurring across places and years point to a practice, not isolated cases."
    >
      <LinkedBars
        items={items.map((i) => ({
          label: lab(vocab, i.k),
          cell: i.cell,
          href: casesHref({ method: i.k }),
        }))}
        unit="acts"
      />
    </Figure>
  );
}

// What became of the victims: the result recorded on each act.
async function chartOutcome({ c, vocab }: Ctx2) {
  const t = await tally(c, (vis) => {
    const [va, vp] = vis('act', 'a');
    return [
      `SELECT a.status_at_end_of_act AS k, COUNT(*) AS n FROM act a WHERE ${va} GROUP BY k`,
      vp,
    ];
  });
  const items = [...t]
    .map(([key, cell]) => ({ k: key.split('|')[0], cell }))
    .sort((a, b) => (a.k ? 0 : 1) - (b.k ? 0 : 1) || b.cell.all - a.cell.all);
  await vocab.load(items.map((i) => i.k));
  return (
    <Figure title="What became of the victims (status at the end of the act)">
      <LinkedBars
        items={items.map((i) => ({
          label: lab(vocab, i.k),
          cell: i.cell,
          href: casesHref({ status: i.k }),
        }))}
        unit="acts"
      />
    </Figure>
  );
}

// Linked events: how events were connected (for example an arrest followed by a killing).
async function chartChains({ c, vocab }: Ctx2) {
  const u = c.get('user')!;
  const [v1, p1] = visibleClause(u, 'event', 'e1');
  const [v2, p2] = visibleClause(u, 'event', 'e2');
  const rows = (
    await c.env.DB.prepare(
      `SELECT ch.event, ch.related_event, ch.type_of_chain_of_events AS t, e1.event_title AS t1, e2.event_title AS t2, e2.initial_date AS d2, e2.initial_date_type AS dt2
    FROM chain_of_events ch JOIN event e1 ON e1.event_record_number = ch.event JOIN event e2 ON e2.event_record_number = ch.related_event
    WHERE ${v1} AND ${v2} ORDER BY e1.event_title, e2.initial_date`,
    )
      .bind(...p1, ...p2)
      .all<Row>()
  ).results;
  const hidden =
    (await c.env.DB.prepare('SELECT COUNT(*) AS n FROM chain_of_events').first<Row>())!.n -
    rows.length;
  await vocab.load(rows.map((r) => r.t));
  const groups = new Map<string, Row[]>();
  for (const r of rows) (groups.get(r.event) ?? groups.set(r.event, []).get(r.event)!).push(r);
  return (
    <Figure
      title="Linked events: which incidents belong together"
      note={
        hidden > 0
          ? `${hidden < 3 ? 'Fewer than 3' : hidden} further links involve events you cannot open.`
          : 'Links come from the chain-of-events records on each event.'
      }
    >
      {groups.size === 0 ? (
        <p class="muted">No chains of events recorded yet.</p>
      ) : (
        <ul class="chains">
          {[...groups].map(([id, list]) => (
            <li>
              <a href={`/events/${id}`}>
                <b>{list[0].t1}</b>
              </a>{' '}
              <span class="muted">({list.length} linked)</span>
              {new Set(list.map((r) => r.t)).size === 1 && list[0].t && (
                <>
                  <br />
                  <span class="tag first">{vocab.label(list[0].t)}</span>
                </>
              )}
              <ul>
                {list.map((r) => (
                  <li>
                    <a href={`/events/${r.related_event}`}>{r.t2}</a>
                    {r.d2 && <span class="muted"> · {fmtDate(r.d2, r.dt2)}</span>}
                    {new Set(list.map((x) => x.t)).size > 1 && r.t && (
                      <span class="tag">{vocab.label(r.t)}</span>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Figure>
  );
}

// What the findings rest on: kinds of source behind the events.
async function chartSources({ c, vocab }: Ctx2) {
  const t = await tally(c, (vis) => {
    const [vi, vp] = vis('information', 'inf');
    return [
      `SELECT m.vocab AS k, COUNT(DISTINCT inf.information_record_number) AS n FROM information inf LEFT JOIN multi m ON m.entity = 'information' AND m.record = inf.information_record_number AND m.field = 'type_of_source_material' WHERE ${vi} GROUP BY k`,
      vp,
    ];
  });
  const support = await tally(c, (vis) => {
    const [ve, vp] = vis('event', 'e');
    return [
      `SELECT CASE WHEN n = 0 THEN '0' WHEN n = 1 THEN '1' WHEN n = 2 THEN '2' ELSE '3+' END AS k, COUNT(*) AS n FROM (SELECT (SELECT COUNT(*) FROM information i WHERE i.event = e.event_record_number) AS n FROM event e WHERE ${ve}) GROUP BY k`,
      vp,
    ];
  });
  const items = [...t]
    .map(([key, cell]) => ({ k: key.split('|')[0], cell }))
    .sort((a, b) => b.cell.all - a.cell.all);
  await vocab.load(items.map((i) => i.k));
  const SUP: [string, string][] = [
    ['0', 'No source recorded'],
    ['1', 'One source'],
    ['2', 'Two sources'],
    ['3+', 'Three or more'],
  ];
  return (
    <Figure
      title="What the findings rest on: sources"
      note="The second list shows how many events rest on a single source and how many are confirmed by several."
    >
      <LinkedBars
        items={items.map((i) => ({
          label: lab(vocab, i.k),
          cell: i.cell,
          href: i.k
            ? `/analysis/search?run=1&type=information&field=type_of_source_material&term=${i.k}&narrower=1`
            : undefined,
        }))}
        unit="sources"
      />
      <h3 class="sub">Events by number of sources</h3>
      <LinkedBars
        items={SUP.filter(([k]) => support.has(`${k}|`)).map(([k, l]) => ({
          label: l,
          cell: support.get(`${k}|`)!,
        }))}
        unit="events"
      />
    </Figure>
  );
}

/**
 * What is not recorded: how many acts lack a date, a victim's sex or age, a perpetrator, an
 * outcome or a method, and how many events lack a place, coordinates or a source. Showing the gaps
 * keeps the other charts honest.
 */
async function chartGaps({ c }: Ctx2) {
  const a = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total,
    SUM(COALESCE(initial_date,'') <> '') AS dated,
    SUM(EXISTS (SELECT 1 FROM person p WHERE p.person_record_number = act.victim AND COALESCE(p.sex,'') <> '')) AS sex,
    SUM(COALESCE(age_at_time_of_victimisation,'') <> '') AS age,
    SUM(EXISTS (SELECT 1 FROM involvement i WHERE i.act = act.act_record_number)) AS perp,
    SUM(COALESCE(status_at_end_of_act,'') <> '') AS outcome,
    SUM(EXISTS (SELECT 1 FROM multi m WHERE m.entity = 'act' AND m.record = act.act_record_number AND m.field = 'method_of_violence')) AS method
    FROM act`,
  ).first<Row>();
  const e = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total,
    SUM(EXISTS (SELECT 1 FROM multi m WHERE m.entity = 'event' AND m.record = event.event_record_number AND m.field = 'local_geographical_area')) AS area,
    SUM(event_location_latitude IS NOT NULL) AS gps,
    SUM(EXISTS (SELECT 1 FROM information i WHERE i.event = event.event_record_number)) AS source
    FROM event`,
  ).first<Row>();
  if (!a || !a.total)
    return (
      <Figure title="What is not recorded">
        <p class="muted">No acts yet.</p>
      </Figure>
    );
  const pct = (n: number, t: number) => (t ? Math.round((n / t) * 100) : 0);
  const line = (label: string, n: number, t: number) => (
    <tr>
      <th scope="row">{label}</th>
      <td>
        {n} of {t}
      </td>
      <td>
        <svg class="bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
          <rect class="known" x="0" y="0" height="8" width={Math.max(0, pct(n, t))} rx="1.5" />
        </svg>
        <span class="n">{pct(n, t)}%</span>
      </td>
    </tr>
  );
  return (
    <Figure
      title="What is recorded, and what is missing"
      note="Every chart above is only as complete as these fields. Gaps here are the first thing to fill before drawing conclusions."
    >
      <table class="lbars gaps">
        <tbody>
          {line('Acts with a date', a.dated, a.total)}
          {line("Acts with the victim's sex", a.sex, a.total)}
          {line('Acts with the age at the time', a.age, a.total)}
          {line('Acts with a perpetrator', a.perp, a.total)}
          {line('Acts with a method of violence', a.method, a.total)}
          {line('Acts with an outcome', a.outcome, a.total)}
          {line('Events with a local area', e!.area, e!.total)}
          {line('Events with a map point', e!.gps, e!.total)}
          {line('Events with at least one source', e!.source, e!.total)}
        </tbody>
      </table>
    </Figure>
  );
}

// Chart key to drawing function.
const RENDER: Record<string, (x: Ctx2) => Promise<Child>> = {
  acts: chartActs,
  perp_act: chartPerpAct,
  victim_sex_act: chartVictimSex,
  timeline: chartTimeline,
  area: chartArea,
  methods: chartMethods,
  outcome: chartOutcome,
  chains: chartChains,
  sources: chartSources,
  gaps: chartGaps,
};

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "12 Mar 2004" from "2004-03-12".
const niceDate = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number);
  return m ? `${dd} ${MON[m - 1]} ${y}` : String(y);
};

// Splits stored text into paragraphs.
const paras = (s?: string | null) =>
  (s ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => <p>{p}</p>);

// ---------- pages ----------

/**
 * The Findings page: each finding with its source, and under it the charts that bear on it.
 */
findings.get('/', async (c) => {
  const u = c.get('user')!;
  const list = (await c.env.DB.prepare('SELECT * FROM findings ORDER BY position, id').all<Row>())
    .results;
  const periods = (await c.env.DB.prepare('SELECT * FROM periods ORDER BY start_date').all<Row>())
    .results;
  const x: Ctx2 = { c, vocab: vocabFor(c), periods };
  const cache = new Map<string, Child>();
  const chart = async (k: string) => {
    if (!cache.has(k)) cache.set(k, await RENDER[k](x));
    return cache.get(k)!;
  };
  const panels: Child[] = [];
  for (const f of list) {
    const keys = String(f.charts ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((k) => CHART_KEYS.has(k));
    const charts: Child[] = [];
    for (const k of keys) charts.push(await chart(k));
    panels.push(
      <section class="finding" id={`f${f.id}`}>
        <h2>{f.question}</h2>
        {f.finding && (
          <div class="card statement">
            <p class="label">The finding</p>
            {paras(f.finding)}
            {f.source && <p class="cite">Source: {f.source}</p>}
          </div>
        )}
        {f.reference && (
          <div class="card reference">
            <p class="label">The source's own figures</p>
            {paras(f.reference)}
          </div>
        )}
        {charts.length > 0 && (
          <>
            <p class="label">What the cases in this database show</p>
            <div class="charts">{charts}</div>
          </>
        )}
      </section>,
    );
  }
  const unused = list.length === 0 ? CHARTS.map(([k]) => k) : [];
  const fallback: Child[] = [];
  for (const k of unused) fallback.push(await chart(k));
  return page(
    c,
    'Findings',
    <>
      <div class="head">
        <h1>Findings</h1>
        {isAdmin(u) && (
          <a class="btn" href="/findings/manage">
            Edit findings and periods
          </a>
        )}
      </div>
      <p class="lead">
        Each finding below sits next to the patterns in the documented cases, so anyone can check it
        without searching. Click any number or bar to open the cases behind it.
      </p>
      <div class="card caveat">
        <p>
          <b>How to read these charts.</b> {CAVEAT} Confidential cases are counted, but where a
          number rests on fewer than 3 cases you cannot open, it shows as "&lt;3", and lists only
          show cases you may open.
        </p>
      </div>
      {list.length > 0 && (
        <nav class="card toc" aria-label="Findings on this page">
          <ol>
            {list.map((f) => (
              <li>
                <a href={`#f${f.id}`}>{f.question}</a>
              </li>
            ))}
          </ol>
        </nav>
      )}
      {panels}
      {fallback.length > 0 && (
        <>
          {isAdmin(u) && (
            <p class="muted">
              No findings written yet. <a href="/findings/manage">Add the first one</a>. Meanwhile,
              here are all the charts.
            </p>
          )}
          <div class="charts">{fallback}</div>
        </>
      )}
    </>,
  );
});

// The cases behind a number.
/**
 * The cases behind a number. The filters in the address are checked against the same keys the
 * charts use, and only records the viewer may open are listed. If some cases are hidden, the page
 * says how many are hidden (with the same "fewer than 3" rule), never which ones.
 */
findings.get('/cases', async (c) => {
  const u = c.get('user')!;
  const q = c.req.query();
  const where: string[] = [];
  const params: unknown[] = [];
  const desc: string[] = [];
  const vocab = vocabFor(c);
  const num = (v?: string) => v !== undefined && (v === NONE || /^\d{1,14}$/.test(v));
  await vocab.load([q.act, q.perp, q.sex, q.method, q.status].filter((v) => v && v !== NONE));
  const vl = (v: string) => (v === NONE ? '(not recorded)' : vocab.label(v));
  if (num(q.act)) {
    where.push(q.act === NONE ? "COALESCE(type_of_act,'') = ''" : 'type_of_act = ?');
    if (q.act !== NONE) params.push(q.act);
    desc.push(`Act: ${vl(q.act)}`);
  }
  if (num(q.status)) {
    where.push(
      q.status === NONE ? "COALESCE(status_at_end_of_act,'') = ''" : 'status_at_end_of_act = ?',
    );
    if (q.status !== NONE) params.push(q.status);
    desc.push(`Outcome: ${vl(q.status)}`);
  }
  if (num(q.perp)) {
    where.push(
      q.perp === NONE
        ? "act_record_number IN (SELECT i.act FROM involvement i WHERE NOT EXISTS (SELECT 1 FROM multi m WHERE m.entity = 'involvement' AND m.record = i.involvement_record_number AND m.field = 'type_of_perpetrator'))"
        : "act_record_number IN (SELECT i.act FROM involvement i JOIN multi m ON m.entity = 'involvement' AND m.record = i.involvement_record_number AND m.field = 'type_of_perpetrator' WHERE m.vocab = ?)",
    );
    if (q.perp !== NONE) params.push(q.perp);
    desc.push(`Perpetrator: ${vl(q.perp)}`);
  }
  if (num(q.sex)) {
    where.push(
      q.sex === NONE
        ? "NOT EXISTS (SELECT 1 FROM person p WHERE p.person_record_number = act.victim AND COALESCE(p.sex,'') <> '')"
        : 'victim IN (SELECT person_record_number FROM person WHERE sex = ?)',
    );
    if (q.sex !== NONE) params.push(q.sex);
    desc.push(`Victim's sex: ${vl(q.sex)}`);
  }
  if (num(q.method) && q.method !== NONE) {
    where.push(
      "act_record_number IN (SELECT record FROM multi WHERE entity = 'act' AND field = 'method_of_violence' AND vocab = ?)",
    );
    params.push(q.method);
    desc.push(`Method: ${vl(q.method)}`);
  }
  if (/^\d{4}$/.test(q.year ?? '')) {
    where.push('substr(initial_date,1,4) = ?');
    params.push(q.year);
    desc.push(`Year: ${q.year}`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(q.to ?? '')) {
    where.push('initial_date >= ? AND initial_date < ?');
    params.push(q.from, q.to);
    desc.push(`Began between ${niceDate(q.from)} and ${niceDate(q.to)}`);
  }
  if (where.length === 0) return c.redirect('/findings');
  const w = where.join(' AND ');
  const total = (await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM act WHERE ${w}`)
    .bind(...params)
    .first<Row>())!.n as number;
  const rows = await listRows(c.env, u, 'act', w, params, 'initial_date, created_at', 2000);
  const hidden = total - rows.length;
  const [vp, vpp] = visibleClause(u, 'person', 'person');
  const [ve, vep] = visibleClause(u, 'event', 'event');
  const ids = (k: string) => [...new Set(rows.map((r) => r[k]).filter(Boolean))];
  const persons = new Map<string, Row>();
  const evs = new Map<string, Row>();
  for (let i = 0; i < ids('victim').length; i += 90) {
    const ch = ids('victim').slice(i, i + 90);
    for (const r of (
      await c.env.DB.prepare(
        `SELECT person_record_number, person_name FROM person WHERE person_record_number IN (${ch.map(() => '?').join(',')}) AND ${vp}`,
      )
        .bind(...ch, ...vpp)
        .all<Row>()
    ).results)
      persons.set(r.person_record_number, r);
  }
  for (let i = 0; i < ids('event').length; i += 90) {
    const ch = ids('event').slice(i, i + 90);
    for (const r of (
      await c.env.DB.prepare(
        `SELECT event_record_number, event_title FROM event WHERE event_record_number IN (${ch.map(() => '?').join(',')}) AND ${ve}`,
      )
        .bind(...ch, ...vep)
        .all<Row>()
    ).results)
      evs.set(r.event_record_number, r);
  }
  await vocab.load(rows.flatMap((r) => [r.type_of_act, r.status_at_end_of_act]));
  await audit(c.env, u, 'view', 'act', undefined, `findings: ${desc.join('; ')}`.slice(0, 500));
  return page(
    c,
    'Cases behind a number',
    <>
      <p class="crumbs">
        <a href="/findings">Findings</a>
      </p>
      <h1>
        {rows.length} case{rows.length === 1 ? '' : 's'}
      </h1>
      <p class="muted">{desc.join(' · ')}</p>
      {hidden > 0 && (
        <p class="card caveat">
          {hidden < 3 ? 'Fewer than 3' : hidden} further case{hidden === 1 ? ' is' : 's are'}{' '}
          confidential and not listed. They are counted in the charts.
        </p>
      )}
      {rows.length === 0 ? (
        <Empty>No cases you can open.</Empty>
      ) : (
        <div class="tablewrap">
          <table class="list">
            <thead>
              <tr>
                <th>Act</th>
                <th>Victim</th>
                <th>Event</th>
                <th>Date</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr>
                  <td>
                    <a href={`/events/${r.event}/acts/${r.act_record_number}`}>
                      {vocab.label(r.type_of_act) || 'Act'}
                    </a>
                  </td>
                  <td>
                    {persons.get(r.victim)?.person_name ? (
                      <a href={`/persons/${r.victim}`}>{persons.get(r.victim)!.person_name}</a>
                    ) : (
                      <span class="muted">{r.victim ? 'confidential' : 'not recorded'}</span>
                    )}
                  </td>
                  <td>
                    {evs.get(r.event) ? (
                      <a href={`/events/${r.event}`}>{evs.get(r.event)!.event_title}</a>
                    ) : (
                      <span class="muted">confidential</span>
                    )}
                  </td>
                  <td>{fmtDate(r.initial_date, r.initial_date_type)}</td>
                  <td>{vocab.label(r.status_at_end_of_act)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
});

// ---------- editing (administrators) ----------

// Only administrators write findings and periods.
const adminOnly = (u: User) => isAdmin(u);

// The list of findings and periods, for administrators.
findings.get('/manage', async (c) => {
  if (!adminOnly(c.get('user')!)) return denied(c);
  const list = (
    await c.env.DB.prepare(
      'SELECT id, position, question FROM findings ORDER BY position, id',
    ).all<Row>()
  ).results;
  const periods = (await c.env.DB.prepare('SELECT * FROM periods ORDER BY start_date').all<Row>())
    .results;
  const ptext = periods
    .map((p) => [p.label, p.start_date, p.end_date, p.note ?? ''].join(' | '))
    .join('\n');
  return page(
    c,
    'Edit findings',
    <>
      <p class="crumbs">
        <a href="/findings">Findings</a>
      </p>
      <div class="head">
        <h1>Edit findings</h1>
        <a class="btn primary" href="/findings/new">
          Add a finding
        </a>
      </div>
      {list.length === 0 ? (
        <Empty>No findings yet.</Empty>
      ) : (
        <div class="tablewrap">
          <table class="list">
            <thead>
              <tr>
                <th>Order</th>
                <th>Question</th>
              </tr>
            </thead>
            <tbody>
              {list.map((f) => (
                <tr>
                  <td>{f.position}</td>
                  <td>
                    <a href={`/findings/${f.id}/edit`}>{f.question}</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2>Periods for the timeline</h2>
      <form method="post" action="/findings/periods" class="card form">
        <Csrf ctx={ctx(c)} />
        <div class="field">
          <label for="periods">One period per line: name | start date | end date | note</label>
          <textarea
            id="periods"
            name="periods"
            rows={6}
            placeholder="DOM period | 1989-01-01 | 1998-08-07 | Military Operations Area"
          >
            {ptext}
          </textarea>
          <small class="hint">
            Dates as YYYY-MM-DD. The end date is not included. The note can hold the source's own
            count for the period.
          </small>
        </div>
        <div class="actions">
          <button class="primary">Save periods</button>
        </div>
      </form>
    </>,
  );
});

// Adds a period (a named date range drawn on the timeline).
findings.post('/periods', async (c) => {
  const u = c.get('user')!;
  if (!adminOnly(u)) return denied(c);
  const form = await c.req.formData();
  const lines = String(form.get('periods') ?? '')
    .split('\n')
    .map((l) => l.split('|').map((s) => s.trim()))
    .filter((p) => p[0]);
  const ok = lines
    .filter(
      (p) =>
        /^\d{4}-\d{2}-\d{2}$/.test(p[1] ?? '') &&
        /^\d{4}-\d{2}-\d{2}$/.test(p[2] ?? '') &&
        p[1] < p[2],
    )
    .slice(0, 30);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM periods'),
    ...ok.map((p) =>
      c.env.DB.prepare(
        'INSERT INTO periods (label, start_date, end_date, note) VALUES (?,?,?,?)',
      ).bind(p[0].slice(0, 120), p[1], p[2], (p[3] ?? '').slice(0, 300)),
    ),
  ]);
  await audit(c.env, u, 'edit', 'periods', undefined, `${ok.length} periods`);
  return back(c, '/findings/manage');
});

// The form for a finding: the question, the finding, its source and reference, and which charts to show.
const FindingForm: FC<{ c: C; f?: Row; action: string }> = ({ c, f, action }) => {
  const chosen = new Set(String(f?.charts ?? '').split(','));
  return (
    <form method="post" action={action} class="card form">
      <Csrf ctx={ctx(c)} />
      <div class="field">
        <label for="question">Question this finding answers</label>
        <input
          id="question"
          name="question"
          required
          maxlength={300}
          value={f?.question ?? ''}
          placeholder="Who was responsible for the violations?"
        />
      </div>
      <div class="field">
        <label for="finding">The finding</label>
        <textarea id="finding" name="finding" rows={6} maxlength={5000}>
          {f?.finding ?? ''}
        </textarea>
        <small class="hint">
          The conclusion as the report states it. Leave a blank line between paragraphs.
        </small>
      </div>
      <div class="field">
        <label for="source">Source</label>
        <input
          id="source"
          name="source"
          maxlength={500}
          value={f?.source ?? ''}
          placeholder="Report title, chapter or page"
        />
      </div>
      <div class="field">
        <label for="reference">The source's own figures (optional)</label>
        <textarea id="reference" name="reference" rows={3} maxlength={2000}>
          {f?.reference ?? ''}
        </textarea>
      </div>
      <fieldset class="field">
        <legend>Charts to show with it</legend>
        {CHARTS.map(([k, l]) => (
          <label class="check">
            <input type="checkbox" name="charts" value={k} checked={chosen.has(k)} /> {l}
          </label>
        ))}
      </fieldset>
      <div class="field">
        <label for="position">Order on the page</label>
        <input
          id="position"
          name="position"
          type="number"
          min={0}
          max={999}
          value={String(f?.position ?? 0)}
        />
      </div>
      <div class="actions">
        <button class="primary">Save</button>{' '}
        <a class="btn" href="/findings/manage">
          Cancel
        </a>
      </div>
    </form>
  );
};

findings.get('/new', (c) =>
  adminOnly(c.get('user')!)
    ? page(
        c,
        'Add a finding',
        <>
          <p class="crumbs">
            <a href="/findings/manage">Edit findings</a>
          </p>
          <h1>Add a finding</h1>
          <FindingForm c={c} action="/findings/new" />
        </>,
      )
    : denied(c),
);

findings.get('/:id/edit', async (c) => {
  if (!adminOnly(c.get('user')!)) return denied(c);
  const f = await c.env.DB.prepare('SELECT * FROM findings WHERE id = ?')
    .bind(Number(c.req.param('id')))
    .first<Row>();
  if (!f) return c.notFound();
  return page(
    c,
    'Edit a finding',
    <>
      <p class="crumbs">
        <a href="/findings/manage">Edit findings</a>
      </p>
      <h1>Edit a finding</h1>
      <FindingForm c={c} f={f} action={`/findings/${f.id}/edit`} />
      <form method="post" action={`/findings/${f.id}/delete`} class="card">
        <Csrf ctx={ctx(c)} />
        <button class="danger">Delete this finding</button>
      </form>
    </>,
  );
});

// Saves a finding. Only known chart keys are kept, and the change is audited.
async function saveFinding(c: C, id: number | null) {
  const u = c.get('user')!;
  if (!adminOnly(u)) return denied(c);
  const form = await c.req.formData();
  const s = (k: string, max: number) =>
    String(form.get(k) ?? '')
      .trim()
      .slice(0, max);
  const question = s('question', 300);
  if (!question)
    return page(
      c,
      'Check the form',
      <section class="card narrow">
        <p class="error">Write the question this finding answers.</p>
        <a href="/findings/manage">Back</a>
      </section>,
      400,
    );
  const charts = form
    .getAll('charts')
    .map(String)
    .filter((k) => CHART_KEYS.has(k))
    .join(',');
  const pos = Math.max(0, Math.min(999, Number(form.get('position')) || 0));
  const vals = [
    pos,
    question,
    s('finding', 5000),
    s('source', 500),
    s('reference', 2000),
    charts,
    u.username,
  ];
  if (id)
    await c.env.DB.prepare(
      "UPDATE findings SET position=?, question=?, finding=?, source=?, reference=?, charts=?, updated_by=?, updated_at=datetime('now') WHERE id=?",
    )
      .bind(...vals, id)
      .run();
  else
    await c.env.DB.prepare(
      'INSERT INTO findings (position, question, finding, source, reference, charts, updated_by) VALUES (?,?,?,?,?,?,?)',
    )
      .bind(...vals)
      .run();
  await audit(
    c.env,
    u,
    id ? 'edit' : 'create',
    'findings',
    id ? String(id) : undefined,
    question.slice(0, 200),
  );
  return back(c, '/findings/manage');
}
findings.post('/new', (c) => saveFinding(c, null));
findings.post('/:id/edit', (c) => saveFinding(c, Number(c.req.param('id'))));
// Deletes a finding. The cases themselves are untouched.
findings.post('/:id/delete', async (c) => {
  const u = c.get('user')!;
  if (!adminOnly(u)) return denied(c);
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM findings WHERE id = ?').bind(id).run();
  await audit(c.env, u, 'delete', 'findings', String(id));
  return back(c, '/findings/manage', 'deleted');
});
