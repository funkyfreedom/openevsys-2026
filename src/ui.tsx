/**
 * The building blocks of every page: the layout, form fields, lists and small charts.
 *
 * Pages are written in JSX (HTML-like syntax inside TypeScript) and rendered on the server by
 * Hono. There is no front-end framework: the browser receives finished HTML, plus one small
 * script (`public/app.js`) for the menu button and the filter boxes on long lists.
 *
 * JSX escapes every value it prints. A name typed as `<script>` is shown as text, never run.
 * The only place raw HTML is written is the `<!DOCTYPE html>` line in `Layout`.
 *
 * Most forms are not written by hand: `EntityForm` builds them from the data dictionary, so
 * every field of the original OpenEvsys appears with the right kind of input.
 */

import type { Child, FC } from 'hono/jsx';
import { raw } from 'hono/html';
import { Entity, Field, fieldsOf, ID, LISTS } from './model';
import type { Row, Term, User, Vocab } from './db';

/**
 * What a page needs to know about the request: who is signed in, the CSRF token for its forms, the
 * current path (to highlight the menu) and an optional confirmation message.
 */
export type Ctx = { user: User | null; csrf: string; path: string; flash?: string | null };

// The main menu. `QUICK` is the shorter set shown in the bottom bar on phones.
const NAV: [string, string][] = [
  ['/', 'Dashboard'],
  ['/events', 'Events'],
  ['/persons', 'Persons'],
  ['/documents', 'Documents'],
  ['/findings', 'Findings'],
  ['/analysis', 'Analysis'],
];
const QUICK = ['/', '/events', '/persons', '/findings', '/analysis'];

/**
 * The frame around every page: header with menu, the page content, footer.
 *
 * On phones the menu folds behind a button and a bar of the most used sections stays at the bottom
 * of the screen. `aria-current` marks the section you are in, for screen readers as well as for
 * the eye. Pages are marked `noindex` so search engines never list a case database.
 */
export const Layout: FC<{ ctx: Ctx; title: string; children?: Child }> = ({
  ctx,
  title,
  children,
}) => (
  <>
    {raw('<!DOCTYPE html>')}
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{title} · OpenEvsys 2026</title>
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/app.css" />
        <script src="/app.js" defer></script>
      </head>
      <body>
        <a class="skip" href="#main">
          Skip to content
        </a>
        <header class="top">
          <a class="brand" href="/">
            <img src="/favicon.svg" alt="" width="26" height="26" />
            <span>
              OpenEvsys <b>2026</b>
            </span>
          </a>
          {ctx.user && (
            <>
              <button
                class="burger"
                type="button"
                aria-expanded="false"
                aria-controls="mainnav"
                aria-label="Menu"
              >
                <span></span>
                <span></span>
                <span></span>
              </button>
              <nav id="mainnav" class="mainnav" aria-label="Main">
                {NAV.map(([href, label]) => (
                  <a
                    href={href}
                    aria-current={
                      (href === '/' ? ctx.path === '/' : ctx.path.startsWith(href))
                        ? 'page'
                        : undefined
                    }
                  >
                    {label}
                  </a>
                ))}
                {ctx.user.role === 'admin' && (
                  <a
                    href="/admin"
                    aria-current={ctx.path.startsWith('/admin') ? 'page' : undefined}
                  >
                    Admin
                  </a>
                )}
                <a
                  href="/account"
                  class="me"
                  aria-current={ctx.path.startsWith('/account') ? 'page' : undefined}
                >
                  {ctx.user.username}
                </a>
                <form method="post" action="/logout" class="inline">
                  <Csrf ctx={ctx} />
                  <button class="link">Sign out</button>
                </form>
              </nav>
            </>
          )}
        </header>
        <main id="main">
          {ctx.user?.username === 'demo' && (
            <p class="demo">
              You are using the shared demo account. You can look at everything that is not
              confidential, but you cannot change anything.
            </p>
          )}
          {ctx.flash && (
            <p class="flash" role="status">
              {ctx.flash}
            </p>
          )}
          {children}
        </main>
        {ctx.user && (
          <nav class="bottomnav" aria-label="Quick">
            {NAV.filter(([href]) => QUICK.includes(href)).map(([href, label]) => (
              <a
                href={href}
                aria-current={
                  (href === '/' ? ctx.path === '/' : ctx.path.startsWith(href)) ? 'page' : undefined
                }
              >
                {label}
              </a>
            ))}
          </nav>
        )}
        <footer class="foot">
          OpenEvsys 2026 · a modern rebuild of OpenEvsys, first released by HURIDOCS in 2009 ·{' '}
          <a href="/accessibility">Accessibility</a> · <a href="/about">About</a>
        </footer>
      </body>
    </html>
  </>
);

// Month names for dates known only to the month.
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
/**
 * Shows a date the way it is known.
 *
 * Human rights reports often give only a year or a month. OpenEvsys stores a full date plus a
 * "date type" term from the HURIDOCS thesaurus saying how precise it is, and this function
 * respects it: "1990" stays "1990", "May 2003" stays "May 2003", an estimate reads
 * "about 1998-06-01". Nothing is shown more precisely than the source gave it.
 */
export function fmtDate(d?: string | null, type?: string | null): string {
  if (!d) return '';
  if (type === '03000000000048') return d.slice(0, 4);
  if (type === '02000000000048')
    return `${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''} ${d.slice(0, 4)}`.trim();
  if (type === '01000000000048') return `about ${d}`;
  return d;
}
// "1990 to May 1998": the start and end of a record, each written as precisely as it is known.
export const dateRange = (r: Record<string, any>) =>
  [fmtDate(r.initial_date, r.initial_date_type), fmtDate(r.final_date, r.final_date_type)]
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i)
    .join(' to ');

/**
 * The hidden CSRF field every form must include. See the session middleware in `index.tsx`.
 */
export const Csrf: FC<{ ctx: Ctx }> = ({ ctx }) => (
  <input type="hidden" name="_csrf" value={ctx.csrf} />
);

// The row of section links on an event or person page (Overview, Acts, Sources...).
export const Tabs: FC<{ items: [string, string][]; current: string }> = ({ items, current }) => (
  <nav class="tabs" aria-label="Sections">
    {items.map(([href, label]) => (
      <a href={href} aria-current={href === current ? 'page' : undefined}>
        {label}
      </a>
    ))}
  </nav>
);

// The "Confidential" badge shown next to records marked confidential.
export const Conf: FC<{ row: Row }> = ({ row }) =>
  row?.confidentiality === 'y' ? (
    <span class="badge conf" title="Only admins, its creator and named users can see this">
      Confidential
    </span>
  ) : null;

// ---------- Forms generated from the data dictionary ----------

// The options of a thesaurus drop-down, indented to show the hierarchy of terms.
function termOptions(terms: Term[], selected: Set<string>) {
  return terms.map((t) => (
    <option value={t.vocab_number} selected={selected.has(t.vocab_number)}>
      {'  '.repeat(Math.max(0, t.level))}
      {t.label}
    </option>
  ));
}

// Thesaurus terms needed by a form, by list number, loaded once before the form is drawn.
export type FormLists = Record<number, Term[]>;

// Loads every thesaurus a form for this kind of record uses.
export async function listsFor(e: Entity, vocab: Vocab): Promise<FormLists> {
  const out: FormLists = {};
  for (const f of fieldsOf(e))
    if (f.type === 'vocab' && f.list) out[f.list] = await vocab.list(f.list);
  return out;
}

/**
 * One form field, drawn according to its type in the data dictionary: a text box, a date picker, a
 * checkbox, a pair of coordinates, or a thesaurus drop-down (single or multiple choice, with a
 * filter box for long lists).
 *
 * A checkbox is preceded by a hidden "n" field so that an unticked box still sends a value;
 * `readForm` in db.ts then reads "y" if the box was ticked.
 */
export const FieldInput: FC<{
  f: Field;
  row: Row;
  multi: Record<string, string[]>;
  lists: FormLists;
}> = ({ f, row, multi, lists }) => {
  const id = `f_${f.name}`;
  const v = row?.[f.name] ?? '';
  const help = f.list ? <small class="hint">Thesaurus: {LISTS[f.list] ?? f.list}</small> : null;
  let input: Child;
  switch (f.type) {
    case 'textarea':
      input = (
        <textarea id={id} name={f.name} rows={4}>
          {v}
        </textarea>
      );
      break;
    case 'date':
      input = <input id={id} type="date" name={f.name} value={v} />;
      break;
    case 'radio':
    case 'checkbox':
      return (
        <div class="field check">
          <input type="hidden" name={f.name} value="n" />
          <label>
            <input id={id} type="checkbox" name={f.name} value="y" checked={v === 'y'} /> {f.label}
            {f.name === 'confidentiality' && (
              <small class="hint"> Only admins, the creator and named users will see it.</small>
            )}
          </label>
        </div>
      );
    case 'location':
      return (
        <fieldset class="field">
          <legend>{f.label}</legend>
          <div class="row2">
            <label>
              Latitude{' '}
              <input
                type="number"
                step="any"
                min="-90"
                max="90"
                name={`${f.name}_latitude`}
                value={row?.[`${f.name}_latitude`] ?? ''}
              />
            </label>
            <label>
              Longitude{' '}
              <input
                type="number"
                step="any"
                min="-180"
                max="180"
                name={`${f.name}_longitude`}
                value={row?.[`${f.name}_longitude`] ?? ''}
              />
            </label>
          </div>
        </fieldset>
      );
    case 'vocab': {
      const terms = lists[f.list!] ?? [];
      if (terms.length === 0) {
        return (
          <div class="field">
            <span class="lbl">{f.label}</span>
            <small class="hint">
              No terms in "{LISTS[f.list!]}" yet. An administrator can add local terms under Admin,
              Thesauri.
            </small>
          </div>
        );
      }
      if (f.multi) {
        const sel = new Set(multi[f.name] ?? []);
        input = (
          <select
            id={id}
            name={f.name}
            multiple
            size={Math.min(8, Math.max(3, terms.length))}
            data-filter
          >
            {termOptions(terms, sel)}
          </select>
        );
      } else {
        input = (
          <select id={id} name={f.name} data-filter={terms.length > 25 ? '' : undefined}>
            <option value="">(none)</option>
            {termOptions(terms, new Set(v ? [v] : []))}
          </select>
        );
      }
      break;
    }
    default:
      input = (
        <input
          id={id}
          type="text"
          name={f.name}
          value={v}
          maxlength={f.name.endsWith('_title') ? 500 : 2000}
        />
      );
  }
  return (
    <div class="field">
      <label for={id}>
        {f.label}
        {f.multi && <small class="hint"> (choose one or more)</small>}
      </label>
      {input}
      {help}
    </div>
  );
};

/**
 * The fields a person can type into, split into the main fields and the management fields.
 * Link fields (set by the page) and automatic fields (date of entry, entered by) are left out.
 */
export function editableFields(e: Entity) {
  const all = fieldsOf(e).filter(
    (f) =>
      !['hidden', 'document', 'address'].includes(f.type) &&
      !f.type.startsWith('related') &&
      f.name !== ID[e],
  );
  const auto = new Set(['date_of_entry', 'entered_by', 'date_updated', 'updated_by']);
  return { main: all.filter((f) => !f.mgmt), mgmt: all.filter((f) => f.mgmt && !auto.has(f.name)) };
}

// All editable fields of a record, with the management fields folded into their own section.
export const FormFields: FC<{
  e: Entity;
  row?: Row;
  multi?: Record<string, string[]>;
  lists: FormLists;
}> = (p) => {
  const { main, mgmt } = editableFields(p.e);
  const row = p.row ?? {};
  const multi = p.multi ?? {};
  return (
    <>
      {main.map((f) => (
        <FieldInput f={f} row={row} multi={multi} lists={p.lists} />
      ))}
      {mgmt.length > 0 && (
        <details class="mgmt">
          <summary>Management information</summary>
          {mgmt.map((f) => (
            <FieldInput f={f} row={row} multi={multi} lists={p.lists} />
          ))}
        </details>
      )}
    </>
  );
};

/**
 * A complete form for one kind of record, built from the data dictionary. `before` lets a page put
 * its own fields first (for example the victim picker on an act).
 */
export const EntityForm: FC<{
  ctx: Ctx;
  e: Entity;
  action: string;
  row?: Row;
  multi?: Record<string, string[]>;
  lists: FormLists;
  before?: Child;
  submit?: string;
  cancel: string;
}> = (p) => (
  <form method="post" action={p.action} class="card form">
    <Csrf ctx={p.ctx} />
    {p.before}
    <FormFields e={p.e} row={p.row} multi={p.multi} lists={p.lists} />
    <div class="actions">
      <button class="primary">{p.submit ?? 'Save'}</button>{' '}
      <a class="btn" href={p.cancel}>
        Cancel
      </a>
    </div>
  </form>
);

// ---------- Read-only views ----------

/**
 * Shows a record read-only, as a list of labels and values. Empty fields are left out, thesaurus
 * terms are shown as words in the user's language, and the management fields (who entered it and
 * when) are folded away.
 */
export const FieldList: FC<{
  e: Entity;
  row: Row;
  multi: Record<string, string[]>;
  vocab: Vocab;
  skip?: string[];
}> = ({ e, row, multi, vocab, skip = [] }) => {
  const items: [string, Child][] = [];
  const mg: [string, Child][] = [];
  for (const f of fieldsOf(e)) {
    if (
      ['hidden', 'document', 'address'].includes(f.type) ||
      f.type.startsWith('related') ||
      skip.includes(f.name)
    )
      continue;
    let val: Child = null;
    if (f.type === 'vocab') {
      val = f.multi
        ? (multi[f.name] ?? []).map((n) => vocab.label(n)).join('; ')
        : vocab.label(row[f.name]);
    } else if (f.type === 'location') {
      const la = row[`${f.name}_latitude`],
        lo = row[`${f.name}_longitude`];
      val = la != null && lo != null ? `${la}, ${lo}` : '';
    } else if (f.type === 'radio' || f.type === 'checkbox') {
      val = row[f.name] === 'y' ? 'Yes' : '';
    } else if (f.type === 'date') {
      val = fmtDate(row[f.name], row[`${f.name}_type`]);
    } else val = row[f.name] ?? '';
    if (val === '' || val == null) continue;
    (f.mgmt ? mg : items).push([
      f.label,
      f.type === 'textarea' ? <div class="pre">{val}</div> : val,
    ]);
  }
  return (
    <>
      <dl class="facts">
        {items.map(([k, v]) => (
          <>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </>
        ))}
      </dl>
      {items.length === 0 && <p class="muted">No details recorded yet.</p>}
      {mg.length > 0 && (
        <details class="mgmt">
          <summary>Management information</summary>
          <dl class="facts">
            {mg.map(([k, v]) => (
              <>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </>
            ))}
          </dl>
        </details>
      )}
    </>
  );
};

// The grey line shown when a list has nothing in it.
export const Empty: FC<{ children?: Child }> = ({ children }) => <p class="empty">{children}</p>;

/**
 * Choose a person for a role (victim, perpetrator, source...), or type a new name to create one on
 * the spot. Only people the user may see are offered.
 */
export const PersonPicker: FC<{
  name: string;
  label: string;
  persons: Row[];
  selected?: string | null;
  allowNew?: boolean;
  required?: boolean;
}> = (p) => (
  <fieldset class="field picker">
    <legend>{p.label}</legend>
    <label class="sr" for={`pick_${p.name}`}>
      Existing person
    </label>
    <select id={`pick_${p.name}`} name={p.name} data-filter required={p.required && !p.allowNew}>
      <option value="">
        {p.allowNew ? '(choose a person, or add a new one below)' : '(choose a person)'}
      </option>
      {p.persons.map((r) => (
        <option value={r.person_record_number} selected={r.person_record_number === p.selected}>
          {r.person_name || '(no name)'} · {r.person_record_number}
        </option>
      ))}
    </select>
    {p.allowNew && (
      <label class="newperson">
        Or add a new person by name{' '}
        <input
          type="text"
          name={`${p.name}__new`}
          maxlength={500}
          placeholder="Full name or group name"
        />
      </label>
    )}
  </fieldset>
);

/**
 * A simple bar chart drawn as an HTML table with SVG bars. The numbers are written out, so screen
 * readers read the chart as a table. Inline styles are not used because the content security
 * policy forbids them.
 */
export const Bars: FC<{ data: [string, number][]; title: string }> = ({ data, title }) => {
  const max = Math.max(1, ...data.map((d) => d[1]));
  return (
    <figure class="bars card">
      <figcaption>{title}</figcaption>
      {data.length === 0 ? (
        <p class="muted">No data yet.</p>
      ) : (
        <table>
          <tbody>
            {data.map(([k, n]) => (
              <tr>
                <th scope="row">{k || '(not recorded)'}</th>
                <td>
                  <svg
                    class="bar"
                    viewBox="0 0 100 8"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <rect
                      x="0"
                      y="0"
                      height="8"
                      width={Math.max(1, Math.round((n / max) * 100))}
                      rx="1.5"
                    />
                  </svg>
                  <span class="n">{n}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </figure>
  );
};
