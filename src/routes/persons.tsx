/**
 * Persons: everyone who appears in the records.
 *
 * In the Events methodology one person record covers every role a person plays: victim in one
 * act, source of information for another event, intervening party elsewhere. The "Roles" tab
 * gathers all of them in one place.
 *
 * Each person also has biographic details (education, employment, affiliations, relationships
 * to other people) and addresses, which are managed by the loop over `SUBS` below.
 */

import { back, C, ctx, newApp } from '../app';
import {
  audit,
  deleteRow,
  getMulti,
  getRow,
  listRows,
  readForm,
  Row,
  saveRow,
  vocabNumbers,
} from '../db';
import { ID } from '../model';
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

export const persons = newApp();

// The tabs at the top of a person's pages.
const tabs = (id: string): [string, string][] => [
  [`/persons/${id}`, 'Summary'],
  [`/persons/${id}/roles`, 'Roles in events'],
  [`/persons/${id}/biography`, 'Biographic details'],
  [`/persons/${id}/addresses`, 'Addresses'],
  [`/persons/${id}/documents`, 'Documents'],
];
// Loads the person named in the address, if the user may see them.
const load = (c: C) => getRow(c.env, c.get('user')!, 'person', c.req.param('id')!);
// The person's name, badges and tabs, shown at the top of each of their pages.
const Head = ({ p, current }: { p: Row; current: string }) => (
  <>
    <p class="crumbs">
      <a href="/persons">Persons</a> › {p.person_record_number}
    </p>
    <h1>
      {p.person_name || '(no name)'} <Conf row={p} />
    </h1>
    <Tabs items={tabs(p.person_record_number)} current={current} />
  </>
);

// The list of persons, with a search by name.
persons.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 200);
  const where = q
    ? '(person_name LIKE ? OR other_names LIKE ? OR person_record_number LIKE ?)'
    : '1=1';
  const rows = await listRows(
    c.env,
    c.get('user')!,
    'person',
    where,
    q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [],
    'person_name COLLATE NOCASE',
    2000,
  );
  const vocab = vocabFor(c);
  await vocab.load(rows.flatMap((r) => [r.sex, r.counting_unit]));
  return page(
    c,
    'Persons',
    <>
      <div class="head">
        <h1>Persons</h1>
        {mustEdit(c) && (
          <a class="btn primary" href="/persons/new">
            New person
          </a>
        )}
      </div>
      <p class="muted">
        Victims, perpetrators, sources and intervening parties are all persons: individuals, groups
        or institutions.
      </p>
      <form class="search" method="get" action="/persons" role="search">
        <label class="sr" for="q">
          Search persons
        </label>
        <input id="q" name="q" value={q} placeholder="Search names or number" />
        <button>Search</button>
      </form>
      {rows.length === 0 ? (
        <Empty>No persons found.</Empty>
      ) : (
        <div class="tablewrap">
          <table class="list">
            <thead>
              <tr>
                <th>Name</th>
                <th>Counting unit</th>
                <th>Sex</th>
                <th>Date of birth</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr>
                  <td>
                    <a href={`/persons/${r.person_record_number}`}>
                      {r.person_name || '(no name)'}
                    </a>{' '}
                    <Conf row={r} />
                    <br />
                    <small class="muted">{r.person_record_number}</small>
                  </td>
                  <td>{vocab.label(r.counting_unit)}</td>
                  <td>{vocab.label(r.sex)}</td>
                  <td>{r.date_of_birth}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
});

// The form for a new person.
persons.get('/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const lists = await listsFor('person', vocabFor(c));
  return page(
    c,
    'New person',
    <>
      <h1>New person</h1>
      <EntityForm
        ctx={ctx(c)}
        e="person"
        action="/persons/new"
        lists={lists}
        cancel="/persons"
        submit="Create person"
      />
    </>,
  );
});
persons.post('/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const { values, multi } = readForm('person', await c.req.formData());
  const id = await saveRow(c.env, c.get('user')!, 'person', null, values, multi);
  return back(c, `/persons/${id}`);
});

// A person's details.
persons.get('/:id', async (c) => {
  const p = await load(c);
  if (!p) return notFound(c);
  const vocab = vocabFor(c);
  const multi = await getMulti(c.env, 'person', p.person_record_number);
  await vocab.load(vocabNumbers('person', [p], [multi]));
  await audit(c.env, c.get('user'), 'view', 'person', p.person_record_number);
  return page(
    c,
    p.person_name || 'Person',
    <>
      <Head p={p} current={`/persons/${p.person_record_number}`} />
      <section class="card">
        <FieldList e="person" row={p} multi={multi} vocab={vocab} skip={['person_name']} />
        {mustEdit(c) && (
          <div class="actions">
            <a class="btn" href={`/persons/${p.person_record_number}/edit`}>
              Edit
            </a>{' '}
            <a class="btn danger-outline" href={`/persons/${p.person_record_number}/delete`}>
              Delete
            </a>
          </div>
        )}
      </section>
    </>,
  );
});
// Edit a person.
persons.get('/:id/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const p = await load(c);
  if (!p) return notFound(c);
  const [lists, multi] = await Promise.all([
    listsFor('person', vocabFor(c)),
    getMulti(c.env, 'person', p.person_record_number),
  ]);
  return page(
    c,
    'Edit person',
    <>
      <h1>Edit person</h1>
      <EntityForm
        ctx={ctx(c)}
        e="person"
        action={`/persons/${p.person_record_number}/edit`}
        row={p}
        multi={multi}
        lists={lists}
        cancel={`/persons/${p.person_record_number}`}
      />
    </>,
  );
});
persons.post('/:id/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const p = await load(c);
  if (!p) return notFound(c);
  const { values, multi } = readForm('person', await c.req.formData());
  await saveRow(c.env, c.get('user')!, 'person', p.person_record_number, values, multi);
  return back(c, `/persons/${p.person_record_number}`);
});
// Confirm before deleting a person (and the acts where they are the victim).
persons.get('/:id/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const p = await load(c);
  if (!p) return notFound(c);
  return page(
    c,
    'Delete person',
    <ConfirmDelete
      c={c}
      what={`"${p.person_name || p.person_record_number}"`}
      action={`/persons/${p.person_record_number}/delete`}
      cancel={`/persons/${p.person_record_number}`}
      extra="Every act where this person is the victim, every involvement as perpetrator, and every source or intervention record naming them is deleted too."
    />,
  );
});
persons.post('/:id/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const p = await load(c);
  if (!p) return notFound(c);
  await deleteRow(c.env, c.get('user')!, 'person', p.person_record_number);
  return back(c, '/persons', 'deleted');
});

/**
 * Every role this person plays across the database: victim, perpetrator, source, intervening
 * party. Only records the user may see are listed.
 */
persons.get('/:id/roles', async (c) => {
  const p = await load(c);
  if (!p) return notFound(c);
  const u = c.get('user')!;
  const id = p.person_record_number;
  const asVictim = await listRows(c.env, u, 'act', 'victim = ?', [id]);
  const asPerp = await listRows(c.env, u, 'involvement', 'perpetrator = ?', [id]);
  const asSource = await listRows(c.env, u, 'information', 'source = ?', [id]);
  const asIntv = await listRows(c.env, u, 'intervention', 'intervening_party = ?', [id]);
  const evIds = [...new Set([...asVictim, ...asPerp, ...asSource, ...asIntv].map((r) => r.event))];
  const evs = evIds.length
    ? await listRows(
        c.env,
        u,
        'event',
        `event_record_number IN (${evIds.map(() => '?').join(',')})`,
        evIds,
      )
    : [];
  const emap = new Map(evs.map((e) => [e.event_record_number, e]));
  const vocab = vocabFor(c);
  await vocab.load([
    ...asVictim.map((a) => a.type_of_act),
    ...asPerp.map((i) => i.degree_of_involvement),
  ]);
  const Ev = ({ id: eid, href }: { id: string; href?: string }) => {
    const e = emap.get(eid);
    return e ? (
      <a href={href ?? `/events/${eid}`}>{e.event_title}</a>
    ) : (
      <span class="muted">hidden event</span>
    );
  };
  return page(
    c,
    `${p.person_name}: roles`,
    <>
      <Head p={p} current={`/persons/${id}/roles`} />
      <section class="card">
        <h2>As victim</h2>
        {asVictim.length === 0 ? (
          <Empty>None.</Empty>
        ) : (
          <ul>
            {asVictim.map((a) => (
              <li>
                {vocab.label(a.type_of_act) || 'Act'} in{' '}
                <Ev id={a.event} href={`/events/${a.event}/acts/${a.act_record_number}`} />{' '}
                {a.initial_date && `(${dateRange(a)})`}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section class="card">
        <h2>As perpetrator</h2>
        {asPerp.length === 0 ? (
          <Empty>None.</Empty>
        ) : (
          <ul>
            {asPerp.map((i) => (
              <li>
                <Ev id={i.event} href={`/events/${i.event}/acts/${i.act}`} />{' '}
                {i.degree_of_involvement && `(${vocab.label(i.degree_of_involvement)})`}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section class="card">
        <h2>As source</h2>
        {asSource.length === 0 ? (
          <Empty>None.</Empty>
        ) : (
          <ul>
            {asSource.map((s) => (
              <li>
                <Ev id={s.event} href={`/events/${s.event}/sources`} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section class="card">
        <h2>As intervening party</h2>
        {asIntv.length === 0 ? (
          <Empty>None.</Empty>
        ) : (
          <ul>
            {asIntv.map((s) => (
              <li>
                <Ev id={s.event} href={`/events/${s.event}/interventions`} />{' '}
                {s.date_of_intervention && `(${s.date_of_intervention})`}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>,
  );
});

// ---------- biographic details and addresses ----------
// The two kinds of sub-record a person has. `related` means the record can point to a second person (for family and other relationships).
type Sub = {
  e: 'biographic_details' | 'address';
  slug: string;
  title: string;
  add: string;
  related?: boolean;
};
const SUBS: Sub[] = [
  {
    e: 'biographic_details',
    slug: 'biography',
    title: 'Biographic details',
    add: 'Add biographic details',
    related: true,
  },
  { e: 'address', slug: 'addresses', title: 'Addresses', add: 'Add an address' },
];
// The same five pages (list, add, edit, confirm delete, delete) for both kinds of sub-record.
for (const s of SUBS) {
  const one = async (c: C, p: Row) => {
    const r = await c.env.DB.prepare(`SELECT * FROM ${s.e} WHERE ${ID[s.e]} = ? AND person = ?`)
      .bind(c.req.param('sid'), p.person_record_number)
      .first<Row>();
    if (r && s.e === 'biographic_details' && r.confidentiality === 'y')
      return (await getRow(c.env, c.get('user')!, s.e, r[ID[s.e]])) ? r : null;
    return r;
  };
  persons.get(`/:id/${s.slug}`, async (c) => {
    const p = await load(c);
    if (!p) return notFound(c);
    const u = c.get('user')!;
    const id = p.person_record_number;
    const rows =
      s.e === 'address'
        ? (
            await c.env.DB.prepare('SELECT * FROM address WHERE person = ? ORDER BY start_date')
              .bind(id)
              .all<Row>()
          ).results
        : await listRows(c.env, u, s.e, 'person = ?', [id], 'initial_date');
    const rel = s.related
      ? await listRows(
          c.env,
          u,
          'person',
          `person_record_number IN (SELECT related_person FROM biographic_details WHERE person = ?)`,
          [id],
        )
      : [];
    const rmap = new Map(rel.map((r) => [r.person_record_number, r]));
    const multis = await Promise.all(rows.map((r) => getMulti(c.env, s.e, r[ID[s.e]])));
    const vocab = vocabFor(c);
    await vocab.load(vocabNumbers(s.e, rows, multis));
    return page(
      c,
      `${p.person_name}: ${s.title}`,
      <>
        <Head p={p} current={`/persons/${id}/${s.slug}`} />
        <div class="head">
          <h2>{s.title}</h2>
          {mustEdit(c) && (
            <a class="btn primary" href={`/persons/${id}/${s.slug}/new`}>
              {s.add}
            </a>
          )}
        </div>
        {rows.length === 0 ? (
          <Empty>Nothing recorded yet.</Empty>
        ) : (
          rows.map((r, i) => (
            <article class="card">
              {s.related && r.related_person && (
                <h3>
                  Related person:{' '}
                  {rmap.get(r.related_person) ? (
                    <a href={`/persons/${r.related_person}`}>
                      {rmap.get(r.related_person)!.person_name}
                    </a>
                  ) : (
                    <span class="muted">hidden</span>
                  )}
                </h3>
              )}
              <FieldList e={s.e} row={r} multi={multis[i]} vocab={vocab} />
              {mustEdit(c) && (
                <div class="actions">
                  <a class="btn" href={`/persons/${id}/${s.slug}/${r[ID[s.e]]}/edit`}>
                    Edit
                  </a>{' '}
                  <a
                    class="btn danger-outline"
                    href={`/persons/${id}/${s.slug}/${r[ID[s.e]]}/delete`}
                  >
                    Delete
                  </a>
                </div>
              )}
            </article>
          ))
        )}
      </>,
    );
  });
  const form = async (c: C, p: Row, row?: Row) => {
    const [lists, people, multi] = await Promise.all([
      listsFor(s.e, vocabFor(c)),
      s.related ? visiblePersons(c) : Promise.resolve([]),
      row ? getMulti(c.env, s.e, row[ID[s.e]]) : Promise.resolve({}),
    ]);
    const base = `/persons/${p.person_record_number}/${s.slug}`;
    return page(
      c,
      s.add,
      <>
        <p class="crumbs">
          <a href={base}>{p.person_name}</a>
        </p>
        <h1>{row ? `Edit ${s.title.toLowerCase()}` : s.add}</h1>
        <EntityForm
          ctx={ctx(c)}
          e={s.e}
          action={row ? `${base}/${row[ID[s.e]]}/edit` : `${base}/new`}
          row={row}
          multi={multi}
          lists={lists}
          cancel={base}
          before={
            s.related ? (
              <PersonPicker
                name="related_person"
                label="Related person (optional)"
                persons={people.filter((x) => x.person_record_number !== p.person_record_number)}
                selected={row?.related_person}
                allowNew
              />
            ) : undefined
          }
        />
      </>,
    );
  };
  const save = async (c: C, p: Row, row?: Row) => {
    const f = await c.req.formData();
    const links: Row = { person: p.person_record_number };
    if (s.related) links.related_person = (await resolvePerson(c, f, 'related_person')) ?? null;
    const { values, multi } = readForm(s.e, f);
    await saveRow(c.env, c.get('user')!, s.e, row ? row[ID[s.e]] : null, values, multi, links);
    return back(c, `/persons/${p.person_record_number}/${s.slug}`);
  };
  persons.get(`/:id/${s.slug}/new`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const p = await load(c);
    return p ? form(c, p) : notFound(c);
  });
  persons.post(`/:id/${s.slug}/new`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const p = await load(c);
    return p ? save(c, p) : notFound(c);
  });
  persons.get(`/:id/${s.slug}/:sid/edit`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const p = await load(c);
    if (!p) return notFound(c);
    const r = await one(c, p);
    return r ? form(c, p, r) : notFound(c);
  });
  persons.post(`/:id/${s.slug}/:sid/edit`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const p = await load(c);
    if (!p) return notFound(c);
    const r = await one(c, p);
    return r ? save(c, p, r) : notFound(c);
  });
  persons.get(`/:id/${s.slug}/:sid/delete`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const p = await load(c);
    if (!p) return notFound(c);
    const r = await one(c, p);
    if (!r) return notFound(c);
    const base = `/persons/${p.person_record_number}/${s.slug}`;
    return page(
      c,
      'Delete',
      <ConfirmDelete
        c={c}
        what={`this ${s.title.toLowerCase()} record`}
        action={`${base}/${r[ID[s.e]]}/delete`}
        cancel={base}
      />,
    );
  });
  persons.post(`/:id/${s.slug}/:sid/delete`, async (c) => {
    if (!mustEdit(c)) return denied(c);
    const p = await load(c);
    if (!p) return notFound(c);
    const r = await one(c, p);
    if (!r) return notFound(c);
    await deleteRow(c.env, c.get('user')!, s.e, r[ID[s.e]]);
    return back(c, `/persons/${p.person_record_number}/${s.slug}`, 'deleted');
  });
}

// The documents attached to this person, and a form to attach another.
persons.get('/:id/documents', async (c) => {
  const p = await load(c);
  if (!p) return notFound(c);
  const id = p.person_record_number;
  const docs = await linkedDocs(c, 'person', id);
  const all = mustEdit(c)
    ? await listRows(
        c.env,
        c.get('user')!,
        'document',
        'doc_id NOT IN (SELECT doc_id FROM doc_link WHERE entity = ? AND record = ?)',
        ['person', id],
        'title',
        2000,
      )
    : [];
  return page(
    c,
    `${p.person_name}: documents`,
    <>
      <Head p={p} current={`/persons/${id}/documents`} />
      <h2>Documents</h2>
      {docs.length === 0 ? (
        <Empty>No documents linked.</Empty>
      ) : (
        <ul class="docs">
          {docs.map((d) => (
            <li>
              <a href={`/documents/${d.doc_id}`}>{d.title}</a> <Conf row={d} />
              {mustEdit(c) && (
                <form method="post" action={`/documents/${d.doc_id}/unlink`} class="inline">
                  <input type="hidden" name="_csrf" value={ctx(c).csrf} />
                  <input type="hidden" name="entity" value="person" />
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
              <input type="hidden" name="entity" value="person" />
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
            <a href={`/documents/new?entity=person&record=${encodeURIComponent(id)}`}>
              Upload a new document for this person
            </a>
          </p>
        </section>
      )}
    </>,
  );
});
