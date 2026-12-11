/**
 * Events and everything recorded inside them. This is the heart of the Events methodology.
 *
 * An event page has tabs, and each tab is a section of this file:
 *
 *     Summary                 the event itself
 *     Victims & perpetrators  the acts (one per victim and kind of violation), and inside
 *                             each act its additional details (arrest, killing, torture,
 *                             destruction) and its involvements (who did it, and how)
 *     Sources                 who gave the information (`information` records)
 *     Interventions           what was done in response
 *     Chain of events         links to earlier or later events
 *     Documents               attached files
 *     History                 the audit log for this event, and who may see it if confidential
 *
 * Every record is loaded with `getRow`, which returns nothing if the user may not see it, and
 * every child record is checked to belong to the event in the address. So changing a number in
 * the address never reaches a record of another event or a hidden one.
 */

import { back, C, ctx, newApp } from '../app';
import {
  audit,
  deleteRow,
  getMulti,
  getRow,
  isAdmin,
  listRows,
  readForm,
  Row,
  saveRow,
  visibleClause,
  vocabNumbers,
} from '../db';
import { AD_TYPES, Entity, ID, TITLE } from '../model';
import { Conf, dateRange, Empty, EntityForm, FieldList, listsFor, PersonPicker, Tabs } from '../ui';
import {
  ConfirmDelete,
  denied,
  linkedDocs,
  mustEdit,
  notFound,
  page,
  resolvePerson,
  vocabFor,
  visiblePersons,
} from './common';

export const events = newApp();

// The tabs at the top of every event page.
const tabs = (id: string): [string, string][] => [
  [`/events/${id}`, 'Summary'],
  [`/events/${id}/vp`, 'Victims & perpetrators'],
  [`/events/${id}/sources`, 'Sources'],
  [`/events/${id}/interventions`, 'Interventions'],
  [`/events/${id}/chain`, 'Chain of events'],
  [`/events/${id}/documents`, 'Documents'],
  [`/events/${id}/history`, 'History'],
];

// Loads the event named in the address, if the user may see it.
async function loadEvent(c: C) {
  return getRow(c.env, c.get('user')!, 'event', c.req.param('id')!);
}

// Breadcrumbs, title, dates and tabs, shown at the top of every event page.
const EventHead = ({ c, ev, current }: { c: C; ev: Row; current: string }) => (
  <>
    <p class="crumbs">
      <a href="/events">Events</a> › {ev.event_record_number}
    </p>
    <h1>
      {ev.event_title || '(untitled event)'} <Conf row={ev} />
    </h1>
    <p class="muted">{dateRange(ev)}</p>
    <Tabs items={tabs(ev.event_record_number)} current={current} />
  </>
);

// ---------- list ----------
events.get('/', async (c) => {
  const u = c.get('user')!;
  const q = (c.req.query('q') ?? '').trim().slice(0, 200);
  const where = q
    ? '(event_title LIKE ? OR event_record_number LIKE ? OR event_description LIKE ?)'
    : '1=1';
  const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];
  const rows = await listRows(
    c.env,
    u,
    'event',
    where,
    params,
    'COALESCE(initial_date, created_at) DESC',
    1000,
  );
  const [va, vap] = visibleClause(u, 'act', 'a');
  const counts = await c.env.DB.prepare(
    `SELECT a.event, COUNT(*) AS n FROM act a WHERE ${va} GROUP BY a.event`,
  )
    .bind(...vap)
    .all<Row>();
  const nActs = new Map(counts.results.map((r) => [r.event, r.n]));
  const vocab = vocabFor(c);
  await vocab.load(rows.map((r) => r.violation_status));
  return page(
    c,
    'Events',
    <>
      <div class="head">
        <h1>Events</h1>
        {mustEdit(c) && (
          <a class="btn primary" href="/events/new">
            New event
          </a>
        )}
      </div>
      <form class="search" method="get" action="/events" role="search">
        <label class="sr" for="q">
          Search events
        </label>
        <input id="q" name="q" value={q} placeholder="Search title, number or description" />
        <button>Search</button>
      </form>
      {rows.length === 0 ? (
        <Empty>
          {q ? 'No events match that search.' : 'No events yet. Start by recording one.'}
        </Empty>
      ) : (
        <div class="tablewrap">
          <table class="list">
            <thead>
              <tr>
                <th>Event</th>
                <th>Dates</th>
                <th>Violation status</th>
                <th class="num">Acts</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr>
                  <td>
                    <a href={`/events/${r.event_record_number}`}>{r.event_title || '(untitled)'}</a>{' '}
                    <Conf row={r} />
                    <br />
                    <small class="muted">{r.event_record_number}</small>
                  </td>
                  <td>{dateRange(r)}</td>
                  <td>{vocab.label(r.violation_status)}</td>
                  <td class="num">{nActs.get(r.event_record_number) ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p class="muted">
        {rows.length} event{rows.length === 1 ? '' : 's'} shown.
      </p>
    </>,
  );
});

// ---------- create / edit / delete ----------
events.get('/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const lists = await listsFor('event', vocabFor(c));
  return page(
    c,
    'New event',
    <>
      <h1>New event</h1>
      <EntityForm
        ctx={ctx(c)}
        e="event"
        action="/events/new"
        lists={lists}
        cancel="/events"
        submit="Create event"
      />
    </>,
  );
});
events.post('/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const { values, multi } = readForm('event', await c.req.formData());
  if (!values.event_title) values.event_title = 'Untitled event';
  const id = await saveRow(c.env, c.get('user')!, 'event', null, values, multi);
  return back(c, `/events/${id}`);
});

events.get('/:id', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const vocab = vocabFor(c);
  const multi = await getMulti(c.env, 'event', ev.event_record_number);
  await vocab.load(vocabNumbers('event', [ev], [multi]));
  await audit(c.env, c.get('user'), 'view', 'event', ev.event_record_number);
  const canAccess = isAdmin(c.get('user')!) || ev.created_by === c.get('user')!.username;
  return page(
    c,
    ev.event_title,
    <>
      <EventHead c={c} ev={ev} current={`/events/${ev.event_record_number}`} />
      <section class="card">
        <FieldList e="event" row={ev} multi={multi} vocab={vocab} skip={['event_title']} />
        {mustEdit(c) && (
          <div class="actions">
            <a class="btn" href={`/events/${ev.event_record_number}/edit`}>
              Edit
            </a>
            {ev.confidentiality === 'y' && canAccess && (
              <a class="btn" href={`/events/${ev.event_record_number}/access`}>
                Who can see it
              </a>
            )}
            <a class="btn" href={`/events/${ev.event_record_number}/print`}>
              Print
            </a>
            <a class="btn danger-outline" href={`/events/${ev.event_record_number}/delete`}>
              Delete
            </a>
          </div>
        )}
      </section>
    </>,
  );
});

events.get('/:id/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const lists = await listsFor('event', vocabFor(c));
  const multi = await getMulti(c.env, 'event', ev.event_record_number);
  return page(
    c,
    'Edit event',
    <>
      <p class="crumbs">
        <a href={`/events/${ev.event_record_number}`}>{ev.event_title}</a>
      </p>
      <h1>Edit event</h1>
      <EntityForm
        ctx={ctx(c)}
        e="event"
        action={`/events/${ev.event_record_number}/edit`}
        row={ev}
        multi={multi}
        lists={lists}
        cancel={`/events/${ev.event_record_number}`}
      />
    </>,
  );
});
events.post('/:id/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const { values, multi } = readForm('event', await c.req.formData());
  if (!values.event_title) values.event_title = ev.event_title;
  await saveRow(c.env, c.get('user')!, 'event', ev.event_record_number, values, multi);
  return back(c, `/events/${ev.event_record_number}`);
});

events.get('/:id/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  return page(
    c,
    'Delete event',
    <ConfirmDelete
      c={c}
      what={`the event "${ev.event_title}"`}
      action={`/events/${ev.event_record_number}/delete`}
      cancel={`/events/${ev.event_record_number}`}
      extra="Its acts, involvements, sources, interventions and chain-of-events links go with it. The persons stay."
    />,
  );
});
events.post('/:id/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  await deleteRow(c.env, c.get('user')!, 'event', ev.event_record_number);
  return back(c, '/events', 'deleted');
});

// ---------- victims & perpetrators ----------
/**
 * The "Victims & perpetrators" tab: every act in the event, with its victim, what was done, and
 * who did it. This is the "who did what to whom" view of the methodology.
 */
events.get('/:id/vp', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const u = c.get('user')!;
  const id = ev.event_record_number;
  const acts = await listRows(c.env, u, 'act', 'event = ?', [id], 'initial_date, created_at');
  const invs = await listRows(c.env, u, 'involvement', 'event = ?', [id], 'created_at');
  const people = await listRows(
    c.env,
    u,
    'person',
    `person_record_number IN (SELECT victim FROM act WHERE event = ? UNION SELECT perpetrator FROM involvement WHERE event = ?)`,
    [id, id],
    'person_name',
    2000,
  );
  const pmap = new Map(people.map((p) => [p.person_record_number, p]));
  const vocab = vocabFor(c);
  await vocab.load([
    ...acts.map((a) => a.type_of_act),
    ...invs.map((i) => i.degree_of_involvement),
  ]);
  return page(
    c,
    `${ev.event_title}: victims and perpetrators`,
    <>
      <EventHead c={c} ev={ev} current={`/events/${id}/vp`} />
      <div class="head">
        <h2>Acts</h2>
        {mustEdit(c) && (
          <a class="btn primary" href={`/events/${id}/acts/new`}>
            Add a victim and act
          </a>
        )}
      </div>
      <p class="muted">
        Each act links one victim to what was done to them. Perpetrators are linked to an act
        through an involvement.
      </p>
      {acts.length === 0 ? (
        <Empty>No acts recorded for this event yet.</Empty>
      ) : (
        acts.map((a) => {
          const v = pmap.get(a.victim);
          const mine = invs.filter((i) => i.act === a.act_record_number);
          return (
            <article class="card act">
              <h3>
                <a href={`/events/${id}/acts/${a.act_record_number}`}>
                  {vocab.label(a.type_of_act) || 'Act (type not set)'}
                </a>{' '}
                <Conf row={a} />
              </h3>
              <p>
                <b>Victim:</b>{' '}
                {v ? (
                  <a href={`/persons/${v.person_record_number}`}>
                    {v.person_name || v.person_record_number}
                  </a>
                ) : (
                  <span class="muted">hidden or missing</span>
                )}
                {a.initial_date && <> · {dateRange(a)}</>}
              </p>
              {mine.length > 0 ? (
                <ul class="inv">
                  {mine.map((i) => {
                    const p = pmap.get(i.perpetrator);
                    return (
                      <li>
                        <b>Perpetrator:</b>{' '}
                        {p ? (
                          <a href={`/persons/${p.person_record_number}`}>
                            {p.person_name || p.person_record_number}
                          </a>
                        ) : (
                          <span class="muted">hidden or missing</span>
                        )}
                        {i.degree_of_involvement && <> ({vocab.label(i.degree_of_involvement)})</>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p class="muted">No perpetrator linked.</p>
              )}
            </article>
          );
        })
      )}
    </>,
  );
});

// ---------- acts ----------
// Loads an act, but only if it belongs to this event.
async function loadAct(c: C, ev: Row) {
  const a = await getRow(c.env, c.get('user')!, 'act', c.req.param('aid')!);
  return a && a.event === ev.event_record_number ? a : null;
}

events.get('/:id/acts/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const [lists, persons] = await Promise.all([listsFor('act', vocabFor(c)), visiblePersons(c)]);
  const id = ev.event_record_number;
  return page(
    c,
    'Add act',
    <>
      <p class="crumbs">
        <a href={`/events/${id}/vp`}>{ev.event_title}</a>
      </p>
      <h1>Add a victim and act</h1>
      <EntityForm
        ctx={ctx(c)}
        e="act"
        action={`/events/${id}/acts/new`}
        lists={lists}
        cancel={`/events/${id}/vp`}
        before={<PersonPicker name="victim" label="Victim" persons={persons} allowNew required />}
        submit="Save act"
      />
    </>,
  );
});
events.post('/:id/acts/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const f = await c.req.formData();
  const victim = await resolvePerson(c, f, 'victim');
  if (!victim)
    return page(
      c,
      'Victim needed',
      <section class="card">
        <h1>Choose a victim</h1>
        <p class="error">An act needs a victim. Go back and pick a person or type a new name.</p>
      </section>,
      400,
    );
  const { values, multi } = readForm('act', f);
  const aid = await saveRow(c.env, c.get('user')!, 'act', null, values, multi, {
    event: ev.event_record_number,
    victim,
  });
  return back(c, `/events/${ev.event_record_number}/acts/${aid}`);
});

events.get('/:id/acts/:aid', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const u = c.get('user')!;
  const id = ev.event_record_number;
  const aid = a.act_record_number;
  const vocab = vocabFor(c);
  const multi = await getMulti(c.env, 'act', aid);
  const victim = await getRow(c.env, u, 'person', a.victim);
  const invs = await listRows(c.env, u, 'involvement', 'act = ?', [aid], 'created_at');
  const perps = await listRows(
    c.env,
    u,
    'person',
    `person_record_number IN (SELECT perpetrator FROM involvement WHERE act = ?)`,
    [aid],
  );
  const pmap = new Map(perps.map((p) => [p.person_record_number, p]));
  const ads: [string, Row, Record<string, string[]>][] = [];
  for (const t of AD_TYPES) {
    const r = await c.env.DB.prepare(`SELECT * FROM ${t} WHERE ${t}_record_number = ?`)
      .bind(aid)
      .first<Row>();
    if (r) ads.push([t, r, await getMulti(c.env, t, aid)]);
  }
  await vocab.load([
    ...vocabNumbers('act', [a], [multi]),
    ...invs.map((i) => i.degree_of_involvement),
    ...ads.flatMap(([t, r, m]) => vocabNumbers(t as Entity, [r], [m])),
  ]);
  const missing = AD_TYPES.filter((t) => !ads.some(([x]) => x === t));
  return page(
    c,
    'Act',
    <>
      <p class="crumbs">
        <a href="/events">Events</a> › <a href={`/events/${id}/vp`}>{ev.event_title}</a> › Act
      </p>
      <h1>
        {vocab.label(a.type_of_act) || 'Act'} <Conf row={a} />
      </h1>
      <p>
        <b>Victim:</b>{' '}
        {victim ? (
          <a href={`/persons/${victim.person_record_number}`}>{victim.person_name}</a>
        ) : (
          <span class="muted">hidden or missing</span>
        )}
      </p>
      <section class="card">
        <FieldList e="act" row={a} multi={multi} vocab={vocab} />
        {mustEdit(c) && (
          <div class="actions">
            <a class="btn" href={`/events/${id}/acts/${aid}/edit`}>
              Edit act
            </a>{' '}
            <a class="btn danger-outline" href={`/events/${id}/acts/${aid}/delete`}>
              Delete act
            </a>
          </div>
        )}
      </section>
      {ads.map(([t, r, m]) => (
        <section class="card">
          <h2>{TITLE[t as Entity]} details</h2>
          <FieldList e={t as Entity} row={r} multi={m} vocab={vocab} />
          {mustEdit(c) && (
            <div class="actions">
              <a class="btn" href={`/events/${id}/acts/${aid}/details/${t}`}>
                Edit
              </a>{' '}
              <a class="btn danger-outline" href={`/events/${id}/acts/${aid}/details/${t}/delete`}>
                Remove
              </a>
            </div>
          )}
        </section>
      ))}
      {mustEdit(c) && missing.length > 0 && (
        <p class="muted">
          Add details for:{' '}
          {missing.map((t, i) => (
            <>
              {i > 0 && ' · '}
              <a href={`/events/${id}/acts/${aid}/details/${t}`}>{TITLE[t]}</a>
            </>
          ))}
        </p>
      )}
      <div class="head">
        <h2>Perpetrators</h2>
        {mustEdit(c) && (
          <a class="btn primary" href={`/events/${id}/acts/${aid}/involvements/new`}>
            Add perpetrator
          </a>
        )}
      </div>
      {invs.length === 0 ? (
        <Empty>No perpetrator linked to this act.</Empty>
      ) : (
        <div class="tablewrap">
          <table class="list">
            <thead>
              <tr>
                <th>Perpetrator</th>
                <th>Degree of involvement</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {invs.map((i) => {
                const p = pmap.get(i.perpetrator);
                return (
                  <tr>
                    <td>
                      {p ? (
                        <a href={`/persons/${p.person_record_number}`}>{p.person_name}</a>
                      ) : (
                        <span class="muted">hidden or missing</span>
                      )}{' '}
                      <Conf row={i} />
                    </td>
                    <td>{vocab.label(i.degree_of_involvement)}</td>
                    <td>
                      <a
                        href={`/events/${id}/acts/${aid}/involvements/${i.involvement_record_number}`}
                      >
                        Open
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
});

events.get('/:id/acts/:aid/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const [lists, persons, multi] = await Promise.all([
    listsFor('act', vocabFor(c)),
    visiblePersons(c),
    getMulti(c.env, 'act', a.act_record_number),
  ]);
  const base = `/events/${ev.event_record_number}/acts/${a.act_record_number}`;
  return page(
    c,
    'Edit act',
    <>
      <h1>Edit act</h1>
      <EntityForm
        ctx={ctx(c)}
        e="act"
        action={`${base}/edit`}
        row={a}
        multi={multi}
        lists={lists}
        cancel={base}
        before={
          <PersonPicker
            name="victim"
            label="Victim"
            persons={persons}
            selected={a.victim}
            allowNew
          />
        }
      />
    </>,
  );
});
events.post('/:id/acts/:aid/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const f = await c.req.formData();
  const victim = (await resolvePerson(c, f, 'victim')) ?? a.victim;
  const { values, multi } = readForm('act', f);
  await saveRow(c.env, c.get('user')!, 'act', a.act_record_number, values, multi, { victim });
  await c.env.DB.prepare('UPDATE involvement SET event = ? WHERE act = ?')
    .bind(ev.event_record_number, a.act_record_number)
    .run();
  return back(c, `/events/${ev.event_record_number}/acts/${a.act_record_number}`);
});
events.get('/:id/acts/:aid/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const base = `/events/${ev.event_record_number}/acts/${a.act_record_number}`;
  return page(
    c,
    'Delete act',
    <ConfirmDelete
      c={c}
      what="this act"
      action={`${base}/delete`}
      cancel={base}
      extra="Its perpetrator links and additional details go with it. The persons stay."
    />,
  );
});
events.post('/:id/acts/:aid/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  await deleteRow(c.env, c.get('user')!, 'act', a.act_record_number);
  return back(c, `/events/${ev.event_record_number}/vp`, 'deleted');
});

// Additional details: arrest, killing, torture, destruction (share the act's number)
// True for one of the four kinds of additional details.
const isAd = (t: string): t is (typeof AD_TYPES)[number] =>
  (AD_TYPES as readonly string[]).includes(t);
events.get('/:id/acts/:aid/details/:type', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const t = c.req.param('type');
  if (!isAd(t)) return notFound(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const row = await c.env.DB.prepare(`SELECT * FROM ${t} WHERE ${t}_record_number = ?`)
    .bind(a.act_record_number)
    .first<Row>();
  const [lists, multi] = await Promise.all([
    listsFor(t, vocabFor(c)),
    getMulti(c.env, t, a.act_record_number),
  ]);
  const base = `/events/${ev.event_record_number}/acts/${a.act_record_number}`;
  return page(
    c,
    `${TITLE[t]} details`,
    <>
      <h1>{TITLE[t]} details</h1>
      <EntityForm
        ctx={ctx(c)}
        e={t}
        action={`${base}/details/${t}`}
        row={row ?? {}}
        multi={multi}
        lists={lists}
        cancel={base}
      />
    </>,
  );
});
events.post('/:id/acts/:aid/details/:type', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const t = c.req.param('type');
  if (!isAd(t)) return notFound(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const { values, multi } = readForm(t, await c.req.formData());
  const exists = await c.env.DB.prepare(`SELECT 1 FROM ${t} WHERE ${t}_record_number = ?`)
    .bind(a.act_record_number)
    .first();
  if (!exists)
    await c.env.DB.prepare(`INSERT INTO ${t} (${t}_record_number, created_by) VALUES (?, ?)`)
      .bind(a.act_record_number, c.get('user')!.username)
      .run();
  await saveRow(c.env, c.get('user')!, t, a.act_record_number, values, multi);
  return back(c, `/events/${ev.event_record_number}/acts/${a.act_record_number}`);
});
events.get('/:id/acts/:aid/details/:type/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const t = c.req.param('type');
  if (!isAd(t)) return notFound(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const base = `/events/${ev.event_record_number}/acts/${a.act_record_number}`;
  return page(
    c,
    'Remove details',
    <ConfirmDelete
      c={c}
      what={`the ${TITLE[t].toLowerCase()} details`}
      action={`${base}/details/${t}/delete`}
      cancel={base}
    />,
  );
});
events.post('/:id/acts/:aid/details/:type/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const t = c.req.param('type');
  if (!isAd(t)) return notFound(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  await deleteRow(c.env, c.get('user')!, t, a.act_record_number);
  return back(c, `/events/${ev.event_record_number}/acts/${a.act_record_number}`, 'deleted');
});

// ---------- involvements (perpetrators) ----------
// Loads an involvement, but only if it belongs to this act.
async function loadInv(c: C, a: Row) {
  const i = await getRow(c.env, c.get('user')!, 'involvement', c.req.param('iid')!);
  return i && i.act === a.act_record_number ? i : null;
}
events.get('/:id/acts/:aid/involvements/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const [lists, persons] = await Promise.all([
    listsFor('involvement', vocabFor(c)),
    visiblePersons(c),
  ]);
  const base = `/events/${ev.event_record_number}/acts/${a.act_record_number}`;
  return page(
    c,
    'Add perpetrator',
    <>
      <h1>Add a perpetrator</h1>
      <EntityForm
        ctx={ctx(c)}
        e="involvement"
        action={`${base}/involvements/new`}
        lists={lists}
        cancel={base}
        before={
          <PersonPicker
            name="perpetrator"
            label="Perpetrator (person, group or institution)"
            persons={persons}
            allowNew
            required
          />
        }
        submit="Save involvement"
      />
    </>,
  );
});
events.post('/:id/acts/:aid/involvements/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const f = await c.req.formData();
  const perpetrator = await resolvePerson(c, f, 'perpetrator');
  if (!perpetrator)
    return page(
      c,
      'Perpetrator needed',
      <section class="card">
        <h1>Choose a perpetrator</h1>
        <p class="error">Go back and pick a person or type a new name.</p>
      </section>,
      400,
    );
  const { values, multi } = readForm('involvement', f);
  await saveRow(c.env, c.get('user')!, 'involvement', null, values, multi, {
    act: a.act_record_number,
    event: ev.event_record_number,
    perpetrator,
  });
  return back(c, `/events/${ev.event_record_number}/acts/${a.act_record_number}`);
});
events.get('/:id/acts/:aid/involvements/:iid', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const i = await loadInv(c, a);
  if (!i) return notFound(c);
  const vocab = vocabFor(c);
  const multi = await getMulti(c.env, 'involvement', i.involvement_record_number);
  await vocab.load(vocabNumbers('involvement', [i], [multi]));
  const p = await getRow(c.env, c.get('user')!, 'person', i.perpetrator);
  const base = `/events/${ev.event_record_number}/acts/${a.act_record_number}`;
  return page(
    c,
    'Involvement',
    <>
      <p class="crumbs">
        <a href={base}>Back to the act</a>
      </p>
      <h1>
        Involvement <Conf row={i} />
      </h1>
      <p>
        <b>Perpetrator:</b>{' '}
        {p ? (
          <a href={`/persons/${p.person_record_number}`}>{p.person_name}</a>
        ) : (
          <span class="muted">hidden or missing</span>
        )}
      </p>
      <section class="card">
        <FieldList e="involvement" row={i} multi={multi} vocab={vocab} />
        {mustEdit(c) && (
          <div class="actions">
            <a class="btn" href={`${base}/involvements/${i.involvement_record_number}/edit`}>
              Edit
            </a>{' '}
            <a
              class="btn danger-outline"
              href={`${base}/involvements/${i.involvement_record_number}/delete`}
            >
              Delete
            </a>
          </div>
        )}
      </section>
    </>,
  );
});
events.get('/:id/acts/:aid/involvements/:iid/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const i = await loadInv(c, a);
  if (!i) return notFound(c);
  const [lists, persons, multi] = await Promise.all([
    listsFor('involvement', vocabFor(c)),
    visiblePersons(c),
    getMulti(c.env, 'involvement', i.involvement_record_number),
  ]);
  const base = `/events/${ev.event_record_number}/acts/${a.act_record_number}/involvements/${i.involvement_record_number}`;
  return page(
    c,
    'Edit involvement',
    <>
      <h1>Edit involvement</h1>
      <EntityForm
        ctx={ctx(c)}
        e="involvement"
        action={`${base}/edit`}
        row={i}
        multi={multi}
        lists={lists}
        cancel={base}
        before={
          <PersonPicker
            name="perpetrator"
            label="Perpetrator"
            persons={persons}
            selected={i.perpetrator}
            allowNew
          />
        }
      />
    </>,
  );
});
events.post('/:id/acts/:aid/involvements/:iid/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const i = await loadInv(c, a);
  if (!i) return notFound(c);
  const f = await c.req.formData();
  const perpetrator = (await resolvePerson(c, f, 'perpetrator')) ?? i.perpetrator;
  const { values, multi } = readForm('involvement', f);
  await saveRow(c.env, c.get('user')!, 'involvement', i.involvement_record_number, values, multi, {
    perpetrator,
  });
  return back(
    c,
    `/events/${ev.event_record_number}/acts/${a.act_record_number}/involvements/${i.involvement_record_number}`,
  );
});
events.get('/:id/acts/:aid/involvements/:iid/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const i = await loadInv(c, a);
  if (!i) return notFound(c);
  const base = `/events/${ev.event_record_number}/acts/${a.act_record_number}`;
  return page(
    c,
    'Delete involvement',
    <ConfirmDelete
      c={c}
      what="this involvement"
      action={`${base}/involvements/${i.involvement_record_number}/delete`}
      cancel={base}
      extra="The person stays."
    />,
  );
});
events.post('/:id/acts/:aid/involvements/:iid/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const a = await loadAct(c, ev);
  if (!a) return notFound(c);
  const i = await loadInv(c, a);
  if (!i) return notFound(c);
  await deleteRow(c.env, c.get('user')!, 'involvement', i.involvement_record_number);
  return back(c, `/events/${ev.event_record_number}/acts/${a.act_record_number}`, 'deleted');
});

// ---------- sources (information) and interventions: same shape ----------
// Sources and interventions have the same shape: a person in a role, an optional second person, and their own fields. One loop below builds the pages for both.
type Sub = {
  e: 'information' | 'intervention';
  slug: string;
  title: string;
  addLabel: string;
  person: [string, string];
  second?: [string, string];
};
const SUBS: Sub[] = [
  {
    e: 'information',
    slug: 'sources',
    title: 'Sources',
    addLabel: 'Add a source',
    person: ['source', 'Source (who gave the information)'],
    second: ['related_person', 'Related person (optional)'],
  },
  {
    e: 'intervention',
    slug: 'interventions',
    title: 'Interventions',
    addLabel: 'Add an intervention',
    person: ['intervening_party', 'Intervening party'],
    second: ['victim', 'On behalf of (victim, optional)'],
  },
];
for (const s of SUBS) {
  const one = async (c: C, ev: Row) => {
    const r = await getRow(c.env, c.get('user')!, s.e, c.req.param('sid')!);
    return r && r.event === ev.event_record_number ? r : null;
  };
  events.get(`/:id/${s.slug}`, async (c) => {
    const ev = await loadEvent(c);
    if (!ev) return notFound(c);
    const u = c.get('user')!;
    const id = ev.event_record_number;
    const rows = await listRows(c.env, u, s.e, 'event = ?', [id], 'created_at');
    const people = await listRows(
      c.env,
      u,
      'person',
      `person_record_number IN (SELECT ${s.person[0]} FROM ${s.e} WHERE event = ?)`,
      [id],
    );
    const pmap = new Map(people.map((p) => [p.person_record_number, p]));
    const vocab = vocabFor(c);
    const multis = await Promise.all(rows.map((r) => getMulti(c.env, s.e, r[ID[s.e]])));
    await vocab.load(vocabNumbers(s.e, rows, multis));
    return page(
      c,
      `${ev.event_title}: ${s.title}`,
      <>
        <EventHead c={c} ev={ev} current={`/events/${id}/${s.slug}`} />
        <div class="head">
          <h2>{s.title}</h2>
          {mustEdit(c) && (
            <a class="btn primary" href={`/events/${id}/${s.slug}/new`}>
              {s.addLabel}
            </a>
          )}
        </div>
        {rows.length === 0 ? (
          <Empty>Nothing recorded yet.</Empty>
        ) : (
          rows.map((r, i) => {
            const p = pmap.get(r[s.person[0]]);
            return (
              <article class="card">
                <h3>
                  {p ? (
                    <a href={`/persons/${p.person_record_number}`}>{p.person_name}</a>
                  ) : (
                    <span class="muted">Person hidden or missing</span>
                  )}{' '}
                  <Conf row={r} />
                </h3>
                <FieldList e={s.e} row={r} multi={multis[i]} vocab={vocab} />
                {mustEdit(c) && (
                  <div class="actions">
                    <a class="btn" href={`/events/${id}/${s.slug}/${r[ID[s.e]]}/edit`}>
                      Edit
                    </a>{' '}
                    <a
                      class="btn danger-outline"
                      href={`/events/${id}/${s.slug}/${r[ID[s.e]]}/delete`}
                    >
                      Delete
                    </a>
                  </div>
                )}
              </article>
            );
          })
        )}
      </>,
    );
  });
  const form = async (c: C, ev: Row, row?: Row) => {
    const [lists, persons, multi] = await Promise.all([
      listsFor(s.e, vocabFor(c)),
      visiblePersons(c),
      row ? getMulti(c.env, s.e, row[ID[s.e]]) : Promise.resolve({}),
    ]);
    const base = `/events/${ev.event_record_number}/${s.slug}`;
    return page(
      c,
      s.addLabel,
      <>
        <p class="crumbs">
          <a href={base}>{ev.event_title}</a>
        </p>
        <h1>{row ? `Edit ${TITLE[s.e].toLowerCase()}` : s.addLabel}</h1>
        <EntityForm
          ctx={ctx(c)}
          e={s.e}
          action={row ? `${base}/${row[ID[s.e]]}/edit` : `${base}/new`}
          row={row}
          multi={multi}
          lists={lists}
          cancel={base}
          before={
            <>
              <PersonPicker
                name={s.person[0]}
                label={s.person[1]}
                persons={persons}
                selected={row?.[s.person[0]]}
                allowNew
                required={!row}
              />
              {s.second && (
                <PersonPicker
                  name={s.second[0]}
                  label={s.second[1]}
                  persons={persons}
                  selected={row?.[s.second[0]]}
                />
              )}
            </>
          }
        />
      </>,
    );
  };
  const save = async (c: C, ev: Row, row?: Row) => {
    const f = await c.req.formData();
    const main = (await resolvePerson(c, f, s.person[0])) ?? row?.[s.person[0]];
    if (!main)
      return page(
        c,
        'Person needed',
        <section class="card">
          <h1>Choose a person</h1>
          <p class="error">Go back and pick a person or type a new name.</p>
        </section>,
        400,
      );
    const links: Row = { event: ev.event_record_number, [s.person[0]]: main };
    if (s.second) links[s.second[0]] = (await resolvePerson(c, f, s.second[0])) ?? null;
    const { values, multi } = readForm(s.e, f);
    await saveRow(c.env, c.get('user')!, s.e, row ? row[ID[s.e]] : null, values, multi, links);
    return back(c, `/events/${ev.event_record_number}/${s.slug}`);
  };
  events.get(`/:id/${s.slug}/new`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const ev = await loadEvent(c);
    return ev ? form(c, ev) : notFound(c);
  });
  events.post(`/:id/${s.slug}/new`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const ev = await loadEvent(c);
    return ev ? save(c, ev) : notFound(c);
  });
  events.get(`/:id/${s.slug}/:sid/edit`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const ev = await loadEvent(c);
    if (!ev) return notFound(c);
    const r = await one(c, ev);
    return r ? form(c, ev, r) : notFound(c);
  });
  events.post(`/:id/${s.slug}/:sid/edit`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const ev = await loadEvent(c);
    if (!ev) return notFound(c);
    const r = await one(c, ev);
    return r ? save(c, ev, r) : notFound(c);
  });
  events.get(`/:id/${s.slug}/:sid/delete`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const ev = await loadEvent(c);
    if (!ev) return notFound(c);
    const r = await one(c, ev);
    if (!r) return notFound(c);
    const base = `/events/${ev.event_record_number}/${s.slug}`;
    return page(
      c,
      'Delete',
      <ConfirmDelete
        c={c}
        what={`this ${TITLE[s.e].toLowerCase()}`}
        action={`${base}/${r[ID[s.e]]}/delete`}
        cancel={base}
        extra="The persons stay."
      />,
    );
  });
  events.post(`/:id/${s.slug}/:sid/delete`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const ev = await loadEvent(c);
    if (!ev) return notFound(c);
    const r = await one(c, ev);
    if (!r) return notFound(c);
    await deleteRow(c.env, c.get('user')!, s.e, r[ID[s.e]]);
    return back(c, `/events/${ev.event_record_number}/${s.slug}`, 'deleted');
  });
}

// ---------- chain of events ----------
events.get('/:id/chain', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const u = c.get('user')!;
  const id = ev.event_record_number;
  const rows = await c.env.DB.prepare(
    'SELECT * FROM chain_of_events WHERE event = ? OR related_event = ? ORDER BY created_at',
  )
    .bind(id, id)
    .all<Row>();
  const otherIds = rows.results.map((r) => (r.event === id ? r.related_event : r.event));
  const others = otherIds.length
    ? await listRows(
        c.env,
        u,
        'event',
        `event_record_number IN (${otherIds.map(() => '?').join(',')})`,
        otherIds,
      )
    : [];
  const omap = new Map(others.map((o) => [o.event_record_number, o]));
  const vocab = vocabFor(c);
  await vocab.load(rows.results.map((r) => r.type_of_chain_of_events));
  return page(
    c,
    `${ev.event_title}: chain of events`,
    <>
      <EventHead c={c} ev={ev} current={`/events/${id}/chain`} />
      <div class="head">
        <h2>Chain of events</h2>
        {mustEdit(c) && (
          <a class="btn primary" href={`/events/${id}/chain/new`}>
            Link another event
          </a>
        )}
      </div>
      {rows.results.length === 0 ? (
        <Empty>This event is not linked to other events.</Empty>
      ) : (
        <div class="tablewrap">
          <table class="list">
            <thead>
              <tr>
                <th>Linked event</th>
                <th>Type of link</th>
                <th>Remarks</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.results.map((r) => {
                const oid = r.event === id ? r.related_event : r.event;
                const o = omap.get(oid);
                return (
                  <tr>
                    <td>
                      {o ? (
                        <a href={`/events/${oid}`}>{o.event_title}</a>
                      ) : (
                        <span class="muted">hidden event</span>
                      )}
                      {r.event !== id && <small class="muted"> (links to this one)</small>}
                    </td>
                    <td>{vocab.label(r.type_of_chain_of_events)}</td>
                    <td>{r.remarks}</td>
                    <td>
                      {mustEdit(c) && r.event === id && (
                        <a href={`/events/${id}/chain/${r.chain_of_events_record_number}/delete`}>
                          Remove
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
});
events.get('/:id/chain/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const all = await listRows(
    c.env,
    c.get('user')!,
    'event',
    'event_record_number <> ?',
    [ev.event_record_number],
    'event_title',
    5000,
  );
  const lists = await listsFor('chain_of_events', vocabFor(c));
  const base = `/events/${ev.event_record_number}/chain`;
  return page(
    c,
    'Link event',
    <>
      <h1>Link another event</h1>
      <EntityForm
        ctx={ctx(c)}
        e="chain_of_events"
        action={`${base}/new`}
        lists={lists}
        cancel={base}
        before={
          <div class="field">
            <label for="re">Related event</label>
            <select id="re" name="related_event" required data-filter>
              <option value="">(choose an event)</option>
              {all.map((o) => (
                <option value={o.event_record_number}>
                  {o.event_title} · {o.event_record_number}
                </option>
              ))}
            </select>
          </div>
        }
      />
    </>,
  );
});
events.post('/:id/chain/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const f = await c.req.formData();
  const rel = String(f.get('related_event') ?? '');
  if (
    !rel ||
    rel === ev.event_record_number ||
    !(await getRow(c.env, c.get('user')!, 'event', rel))
  )
    return notFound(c);
  const { values, multi } = readForm('chain_of_events', f);
  await saveRow(c.env, c.get('user')!, 'chain_of_events', null, values, multi, {
    event: ev.event_record_number,
    related_event: rel,
  });
  return back(c, `/events/${ev.event_record_number}/chain`, 'linked');
});
events.get('/:id/chain/:cid/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const base = `/events/${ev.event_record_number}/chain`;
  return page(
    c,
    'Remove link',
    <ConfirmDelete
      c={c}
      what="this link between events"
      action={`${base}/${c.req.param('cid')}/delete`}
      cancel={base}
      extra="Both events stay."
    />,
  );
});
events.post('/:id/chain/:cid/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const r = await c.env.DB.prepare(
    'SELECT 1 FROM chain_of_events WHERE chain_of_events_record_number = ? AND event = ?',
  )
    .bind(c.req.param('cid'), ev.event_record_number)
    .first();
  if (!r) return notFound(c);
  await deleteRow(c.env, c.get('user')!, 'chain_of_events', c.req.param('cid')!);
  return back(c, `/events/${ev.event_record_number}/chain`, 'unlinked');
});

// ---------- documents linked to the event ----------
events.get('/:id/documents', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const id = ev.event_record_number;
  const docs = await linkedDocs(c, 'event', id);
  const all = mustEdit(c)
    ? await listRows(
        c.env,
        c.get('user')!,
        'document',
        'doc_id NOT IN (SELECT doc_id FROM doc_link WHERE entity = ? AND record = ?)',
        ['event', id],
        'title',
        2000,
      )
    : [];
  return page(
    c,
    `${ev.event_title}: documents`,
    <>
      <EventHead c={c} ev={ev} current={`/events/${id}/documents`} />
      <h2>Documents</h2>
      {docs.length === 0 ? (
        <Empty>No documents linked.</Empty>
      ) : (
        <ul class="docs">
          {docs.map((d) => (
            <li>
              <a href={`/documents/${d.doc_id}`}>{d.title}</a> <Conf row={d} />{' '}
              {d.file_name && <small class="muted">({d.file_name})</small>}
              {mustEdit(c) && (
                <form method="post" action={`/documents/${d.doc_id}/unlink`} class="inline">
                  <input type="hidden" name="_csrf" value={ctx(c).csrf} />
                  <input type="hidden" name="entity" value="event" />
                  <input type="hidden" name="record" value={id} />
                  <button class="link">Unlink</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {mustEdit(c) && (
        <section class="card">
          <h3>Link a document</h3>
          {all.length > 0 && (
            <form method="post" action="/documents/link" class="rowform">
              <input type="hidden" name="_csrf" value={ctx(c).csrf} />
              <input type="hidden" name="entity" value="event" />
              <input type="hidden" name="record" value={id} />
              <label class="sr" for="doc">
                Document
              </label>
              <select id="doc" name="doc_id" data-filter required>
                <option value="">(choose a document)</option>
                {all.map((d) => (
                  <option value={d.doc_id}>{d.title}</option>
                ))}
              </select>
              <button>Link</button>
            </form>
          )}
          <p>
            <a href={`/documents/new?entity=event&record=${encodeURIComponent(id)}`}>
              Upload a new document for this event
            </a>
          </p>
        </section>
      )}
    </>,
  );
});

// ---------- history (audit) and access ----------
events.get('/:id/history', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const id = ev.event_record_number;
  const r = await c.env.DB.prepare(
    `SELECT * FROM audit_log WHERE (entity = 'event' AND record = ?)
    OR (entity = 'act' AND record IN (SELECT act_record_number FROM act WHERE event = ?))
    OR (entity = 'involvement' AND record IN (SELECT involvement_record_number FROM involvement WHERE event = ?))
    OR (entity IN ('information') AND record IN (SELECT information_record_number FROM information WHERE event = ?))
    OR (entity IN ('intervention') AND record IN (SELECT intervention_record_number FROM intervention WHERE event = ?))
    ORDER BY id DESC LIMIT 300`,
  )
    .bind(id, id, id, id, id)
    .all<Row>();
  return page(
    c,
    `${ev.event_title}: history`,
    <>
      <EventHead c={c} ev={ev} current={`/events/${id}/history`} />
      <h2>History</h2>
      <p class="muted">
        Who opened, created, changed or deleted this event and its parts. Times are UTC.
      </p>
      <div class="tablewrap">
        <table class="list">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>Record</th>
            </tr>
          </thead>
          <tbody>
            {r.results.map((a) => (
              <tr>
                <td>{a.at}</td>
                <td>{a.username}</td>
                <td>{a.action}</td>
                <td>
                  {TITLE[a.entity as Entity] ?? a.entity} {a.record}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>,
  );
});

/**
 * Who may see a confidential event: administrators, the person who created it, and the users
 * named here. Only administrators may change this list.
 */
events.get('/:id/access', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const u = c.get('user')!;
  if (!(isAdmin(u) || ev.created_by === u.username)) return denied(c);
  const users = await c.env.DB.prepare(
    "SELECT username, full_name, role FROM users WHERE status = 'active' ORDER BY username",
  ).all<Row>();
  const granted = new Set(
    (
      await c.env.DB.prepare(
        "SELECT username FROM record_access WHERE entity = 'event' AND record = ?",
      )
        .bind(ev.event_record_number)
        .all<Row>()
    ).results.map((r) => r.username),
  );
  return page(
    c,
    'Who can see it',
    <>
      <p class="crumbs">
        <a href={`/events/${ev.event_record_number}`}>{ev.event_title}</a>
      </p>
      <h1>Who can see this confidential event</h1>
      <p>
        Administrators and the person who created it ({ev.created_by}) always can. Tick anyone else
        who should.
      </p>
      <form method="post" class="card">
        <input type="hidden" name="_csrf" value={ctx(c).csrf} />
        {users.results
          .filter((x) => x.role !== 'admin' && x.username !== ev.created_by)
          .map((x) => (
            <div class="field check">
              <label>
                <input
                  type="checkbox"
                  name="u"
                  value={x.username}
                  checked={granted.has(x.username)}
                />{' '}
                {x.full_name || x.username}{' '}
                <small class="muted">
                  ({x.username}, {x.role})
                </small>
              </label>
            </div>
          ))}
        <div class="actions">
          <button class="primary">Save</button>
        </div>
      </form>
    </>,
  );
});
// Saves the access list. Only existing usernames are kept, and the change is audited.
events.post('/:id/access', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const u = c.get('user')!;
  if (!(isAdmin(u) || ev.created_by === u.username)) return denied(c);
  const want = (await c.req.formData()).getAll('u').map(String);
  const valid = new Set(
    (await c.env.DB.prepare('SELECT username FROM users').all<Row>()).results.map(
      (r) => r.username,
    ),
  );
  const s = [
    c.env.DB.prepare("DELETE FROM record_access WHERE entity = 'event' AND record = ?").bind(
      ev.event_record_number,
    ),
  ];
  for (const w of want)
    if (valid.has(w))
      s.push(
        c.env.DB.prepare(
          "INSERT INTO record_access (entity, record, username) VALUES ('event', ?, ?)",
        ).bind(ev.event_record_number, w),
      );
  s.push(
    c.env.DB.prepare(
      "INSERT INTO audit_log (username, action, entity, record, detail) VALUES (?, 'access', 'event', ?, ?)",
    ).bind(u.username, ev.event_record_number, want.join(',')),
  );
  await c.env.DB.batch(s);
  return back(c, `/events/${ev.event_record_number}`, 'access');
});

// ---------- print view ----------
/**
 * A printable report of the whole event: summary, acts, perpetrators, sources and interventions.
 * Printing is audited like an export, because a printout leaves the system.
 */
events.get('/:id/print', async (c) => {
  const ev = await loadEvent(c);
  if (!ev) return notFound(c);
  const u = c.get('user')!;
  const id = ev.event_record_number;
  const vocab = vocabFor(c);
  const em = await getMulti(c.env, 'event', id);
  const acts = await listRows(c.env, u, 'act', 'event = ?', [id], 'initial_date');
  const invs = await listRows(c.env, u, 'involvement', 'event = ?', [id]);
  const people = await listRows(
    c.env,
    u,
    'person',
    `person_record_number IN (SELECT victim FROM act WHERE event = ? UNION SELECT perpetrator FROM involvement WHERE event = ?)`,
    [id, id],
    'person_name',
    2000,
  );
  const pmap = new Map(people.map((p) => [p.person_record_number, p]));
  const am = await Promise.all(acts.map((a) => getMulti(c.env, 'act', a.act_record_number)));
  await vocab.load([
    ...vocabNumbers('event', [ev], [em]),
    ...vocabNumbers('act', acts, am),
    ...invs.map((i) => i.degree_of_involvement),
  ]);
  await audit(c.env, u, 'print', 'event', id);
  return page(
    c,
    `Print: ${ev.event_title}`,
    <article class="print">
      <p class="noprint">
        <a href={`/events/${id}`}>Back</a> · Use your browser's Print command (Ctrl+P or Cmd+P).
      </p>
      <h1>{ev.event_title}</h1>
      <p class="muted">
        {id}
        {ev.confidentiality === 'y' && ' · CONFIDENTIAL'}
      </p>
      <FieldList e="event" row={ev} multi={em} vocab={vocab} skip={['event_title']} />
      <h2>Acts</h2>
      {acts.map((a, i) => (
        <section>
          <h3>
            {vocab.label(a.type_of_act) || 'Act'}:{' '}
            {pmap.get(a.victim)?.person_name ?? 'victim hidden'}
          </h3>
          <FieldList e="act" row={a} multi={am[i]} vocab={vocab} />
          <ul>
            {invs
              .filter((x) => x.act === a.act_record_number)
              .map((x) => (
                <li>
                  Perpetrator: {pmap.get(x.perpetrator)?.person_name ?? 'hidden'}{' '}
                  {x.degree_of_involvement && `(${vocab.label(x.degree_of_involvement)})`}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </article>,
  );
});
