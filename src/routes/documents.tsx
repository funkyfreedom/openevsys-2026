/**
 * Documents: uploaded files (testimony, reports, photos) and their descriptions.
 *
 * Files are kept in Cloudflare R2, private object storage. They are never served from a
 * public address: every download goes through `/documents/:id/download`, which checks the
 * user may see the document and records the download in the audit log.
 *
 * Files are always sent as downloads with a sandbox policy, never opened inside the app, so a
 * file that contains HTML or a script cannot run in the user's signed-in session.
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
import { newId } from '../model';
import { Conf, Csrf, Empty, EntityForm, FieldList, FormFields, listsFor } from '../ui';
import { ConfirmDelete, denied, mustEdit, notFound, page, vocabFor } from './common';

export const documents = newApp();
// Uploads are limited to 25 MB per file.
const MAX_BYTES = 25 * 1024 * 1024;
// Documents can be attached to events and persons.
const LINKABLE = new Set(['event', 'person']);
// Loads the document named in the address, if the user may see it.
const load = (c: C) => getRow(c.env, c.get('user')!, 'document', c.req.param('id')!);

// The list of documents, with a search over title, description and creator.
documents.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 200);
  const rows = await listRows(
    c.env,
    c.get('user')!,
    'document',
    q ? '(title LIKE ? OR description LIKE ? OR creator LIKE ?)' : '1=1',
    q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [],
    'created_at DESC',
    2000,
  );
  const vocab = vocabFor(c);
  await vocab.load(rows.map((r) => r.type));
  return page(
    c,
    'Documents',
    <>
      <div class="head">
        <h1>Documents</h1>
        {mustEdit(c) && (
          <a class="btn primary" href="/documents/new">
            Upload a document
          </a>
        )}
      </div>
      <p class="muted">
        Testimonies, affidavits, photos, reports. Files are stored privately and only signed-in
        users who may see the record can download them.
      </p>
      <form class="search" method="get" action="/documents" role="search">
        <label class="sr" for="q">
          Search documents
        </label>
        <input id="q" name="q" value={q} placeholder="Search title, description, creator" />
        <button>Search</button>
      </form>
      {rows.length === 0 ? (
        <Empty>No documents yet.</Empty>
      ) : (
        <div class="tablewrap">
          <table class="list">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Date created</th>
                <th>File</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr>
                  <td>
                    <a href={`/documents/${r.doc_id}`}>{r.title}</a> <Conf row={r} />
                  </td>
                  <td>{vocab.label(r.type)}</td>
                  <td>{r.datecreated}</td>
                  <td>
                    {r.file_name ? (
                      `${r.file_name} (${Math.ceil((r.file_size ?? 0) / 1024)} KB)`
                    ) : (
                      <span class="muted">no file</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
});

// The upload form.
documents.get('/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const entity = c.req.query('entity');
  const record = c.req.query('record');
  const lists = await listsFor('document', vocabFor(c));
  const link = entity && record && LINKABLE.has(entity) ? { entity, record } : null;
  return page(
    c,
    'Upload',
    <>
      <h1>Upload a document</h1>
      <form method="post" action="/documents/new" enctype="multipart/form-data" class="card form">
        <Csrf ctx={ctx(c)} />
        {link && (
          <>
            <input type="hidden" name="link_entity" value={link.entity} />
            <input type="hidden" name="link_record" value={link.record} />
            <p class="muted">
              It will be linked to {link.entity} {link.record}.
            </p>
          </>
        )}
        <div class="field">
          <label for="file">File</label>
          <input id="file" type="file" name="file" />
          <small class="hint">
            Up to 25 MB. Leave empty to record a document you hold on paper.
          </small>
        </div>
        <FormFields e="document" lists={lists} />
        <div class="actions">
          <button class="primary">Save document</button>{' '}
          <a class="btn" href="/documents">
            Cancel
          </a>
        </div>
      </form>
    </>,
  );
});
/**
 * Saves an uploaded document. The file goes to R2 under a random name (the original name is kept
 * only as a label), stored as plain bytes whatever type the browser claimed.
 */
documents.post('/new', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const u = c.get('user')!;
  const f = await c.req.formData();
  const file = f.get('file');
  const { values, multi } = readForm('document', f);
  if (!values.title)
    values.title = file instanceof File && file.name ? file.name : 'Untitled document';
  const extra: Row = {};
  const id = newId('document');
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_BYTES)
      return page(
        c,
        'Too large',
        <section class="card">
          <h1>File too large</h1>
          <p class="error">The limit is 25 MB.</p>
        </section>,
        413,
      );
    const key = `docs/${id}/${crypto.randomUUID()}`;
    await c.env.DOCS.put(key, file.stream(), {
      httpMetadata: { contentType: 'application/octet-stream' },
    });
    Object.assign(extra, {
      r2_key: key,
      file_name: file.name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 200),
      file_size: file.size,
      mime: (file.type || 'application/octet-stream').slice(0, 100),
      format: (file.type || '').slice(0, 64),
    });
  }
  await c.env.DB.prepare('INSERT INTO document (doc_id, created_by) VALUES (?, ?)')
    .bind(id, u.username)
    .run();
  await saveRow(c.env, u, 'document', id, values, multi);
  if (Object.keys(extra).length)
    await c.env.DB.prepare(
      'UPDATE document SET r2_key = ?, file_name = ?, file_size = ?, mime = ?, format = ? WHERE doc_id = ?',
    )
      .bind(extra.r2_key, extra.file_name, extra.file_size, extra.mime, extra.format, id)
      .run();
  const le = String(f.get('link_entity') ?? '');
  const lr = String(f.get('link_record') ?? '');
  if (LINKABLE.has(le) && lr && (await getRow(c.env, u, le as 'event' | 'person', lr))) {
    await c.env.DB.prepare(
      'INSERT OR IGNORE INTO doc_link (doc_id, entity, record, linked_by) VALUES (?,?,?,?)',
    )
      .bind(id, le, lr, u.username)
      .run();
    return back(c, `/${le === 'event' ? 'events' : 'persons'}/${lr}/documents`, 'uploaded');
  }
  return back(c, `/documents/${id}`, 'uploaded');
});

// A document's description, its file and the records it is attached to.
documents.get('/:id', async (c) => {
  const d = await load(c);
  if (!d) return notFound(c);
  const u = c.get('user')!;
  const vocab = vocabFor(c);
  const multi = await getMulti(c.env, 'document', d.doc_id);
  await vocab.load(vocabNumbers('document', [d], [multi]));
  const links = (
    await c.env.DB.prepare('SELECT entity, record FROM doc_link WHERE doc_id = ?')
      .bind(d.doc_id)
      .all<Row>()
  ).results;
  const named: [string, string, string][] = [];
  for (const l of links) {
    if (!LINKABLE.has(l.entity)) continue;
    const r = await getRow(c.env, u, l.entity, l.record);
    if (r) named.push([l.entity, l.record, l.entity === 'event' ? r.event_title : r.person_name]);
  }
  return page(
    c,
    d.title,
    <>
      <p class="crumbs">
        <a href="/documents">Documents</a> › {d.doc_id}
      </p>
      <h1>
        {d.title} <Conf row={d} />
      </h1>
      <section class="card">
        {d.r2_key ? (
          <p>
            <a class="btn primary" href={`/documents/${d.doc_id}/download`}>
              Download {d.file_name}
            </a>{' '}
            <small class="muted">{Math.ceil((d.file_size ?? 0) / 1024)} KB</small>
          </p>
        ) : (
          <p class="muted">No file attached.</p>
        )}
        <FieldList e="document" row={d} multi={multi} vocab={vocab} skip={['title']} />
        {mustEdit(c) && (
          <div class="actions">
            <a class="btn" href={`/documents/${d.doc_id}/edit`}>
              Edit details
            </a>{' '}
            <a class="btn danger-outline" href={`/documents/${d.doc_id}/delete`}>
              Delete
            </a>
          </div>
        )}
      </section>
      <section class="card">
        <h2>Linked to</h2>
        {named.length === 0 ? (
          <Empty>Not linked to any event or person you can see.</Empty>
        ) : (
          <ul>
            {named.map(([e, r, t]) => (
              <li>
                {e === 'event' ? 'Event' : 'Person'}:{' '}
                <a href={`/${e === 'event' ? 'events' : 'persons'}/${r}`}>{t || r}</a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>,
  );
});

/**
 * Sends a document's file, after checking the user may see the document.
 *
 * The response forces a download (`Content-Disposition: attachment`) and carries a sandbox policy,
 * so even an HTML file cannot run as a page of this site. The file name is cleaned so it cannot
 * break out of the header.
 */
documents.get('/:id/download', async (c) => {
  const d = await load(c);
  if (!d || !d.r2_key) return notFound(c);
  const obj = await c.env.DOCS.get(d.r2_key);
  if (!obj) return notFound(c);
  await audit(c.env, c.get('user'), 'download', 'document', d.doc_id);
  const name = String(d.file_name || 'document').replace(/["\\\r\n]/g, '_');
  return new Response(obj.body, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
});

// Edit a document's description.
documents.get('/:id/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const d = await load(c);
  if (!d) return notFound(c);
  const [lists, multi] = await Promise.all([
    listsFor('document', vocabFor(c)),
    getMulti(c.env, 'document', d.doc_id),
  ]);
  return page(
    c,
    'Edit document',
    <>
      <h1>Edit document details</h1>
      <EntityForm
        ctx={ctx(c)}
        e="document"
        action={`/documents/${d.doc_id}/edit`}
        row={d}
        multi={multi}
        lists={lists}
        cancel={`/documents/${d.doc_id}`}
      />
    </>,
  );
});
documents.post('/:id/edit', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const d = await load(c);
  if (!d) return notFound(c);
  const { values, multi } = readForm('document', await c.req.formData());
  if (!values.title) values.title = d.title;
  await saveRow(c.env, c.get('user')!, 'document', d.doc_id, values, multi);
  return back(c, `/documents/${d.doc_id}`);
});
// Confirm before deleting a document.
documents.get('/:id/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const d = await load(c);
  if (!d) return notFound(c);
  return page(
    c,
    'Delete document',
    <ConfirmDelete
      c={c}
      what={`"${d.title}"`}
      action={`/documents/${d.doc_id}/delete`}
      cancel={`/documents/${d.doc_id}`}
      extra="The stored file is deleted too."
    />,
  );
});
// Deletes the document, its links and its file in R2.
documents.post('/:id/delete', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const d = await load(c);
  if (!d) return notFound(c);
  if (d.r2_key) await c.env.DOCS.delete(d.r2_key);
  await deleteRow(c.env, c.get('user')!, 'document', d.doc_id);
  await c.env.DB.prepare('DELETE FROM doc_link WHERE doc_id = ?').bind(d.doc_id).run();
  return back(c, '/documents', 'deleted');
});

/**
 * Attaches a document to an event or person. Both must exist and be visible to the user, so a
 * crafted form cannot attach to, or reveal, a hidden record.
 */
documents.post('/link', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const u = c.get('user')!;
  const f = await c.req.formData();
  const e = String(f.get('entity') ?? '');
  const r = String(f.get('record') ?? '');
  const docId = String(f.get('doc_id') ?? '');
  if (
    !LINKABLE.has(e) ||
    !(await getRow(c.env, u, e as 'event', r)) ||
    !(await getRow(c.env, u, 'document', docId))
  )
    return notFound(c);
  await c.env.DB.prepare(
    'INSERT OR IGNORE INTO doc_link (doc_id, entity, record, linked_by) VALUES (?,?,?,?)',
  )
    .bind(docId, e, r, u.username)
    .run();
  await audit(c.env, u, 'link', 'document', docId, `${e}:${r}`);
  return back(c, `/${e === 'event' ? 'events' : 'persons'}/${r}/documents`, 'linked');
});
// Detaches a document from a record. The document itself stays.
documents.post('/:id/unlink', async (c) => {
  if (!mustEdit(c)) return denied(c);
  const u = c.get('user')!;
  const f = await c.req.formData();
  const e = String(f.get('entity') ?? '');
  const r = String(f.get('record') ?? '');
  if (!LINKABLE.has(e) || !(await getRow(c.env, u, e as 'event', r))) return notFound(c);
  await c.env.DB.prepare('DELETE FROM doc_link WHERE doc_id = ? AND entity = ? AND record = ?')
    .bind(c.req.param('id'), e, r)
    .run();
  await audit(c.env, u, 'unlink', 'document', c.req.param('id'), `${e}:${r}`);
  return back(c, `/${e === 'event' ? 'events' : 'persons'}/${r}/documents`, 'unlinked');
});
