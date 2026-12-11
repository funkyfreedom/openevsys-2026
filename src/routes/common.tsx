/**
 * Small helpers shared by the route files: drawing a page, refusing access, choosing a person,
 * confirming a deletion, listing a record's documents.
 */

import type { Child } from 'hono/jsx';
import { C, ctx } from '../app';
import { canEdit, getRow, listRows, Row, saveRow, Vocab } from '../db';
import { Entity } from '../model';
import { Layout } from '../ui';

// A thesaurus lookup in the signed-in user's language. Make one per request.
export const vocabFor = (c: C) => new Vocab(c.env, c.get('user')?.lang ?? 'en');

// Draws `body` inside the standard layout, with an HTTP status (200 unless given).
export const page = (c: C, title: string, body: Child, status = 200) =>
  c.html(
    <Layout ctx={ctx(c)} title={title}>
      {body}
    </Layout>,
    status as any,
  );

// The standard "not found" page, also used when the user may not see a record.
export const notFound = (c: C) => c.notFound();
// The page shown when a viewer tries to change something.
export const denied = (c: C) =>
  page(
    c,
    'Not allowed',
    <section class="card">
      <h1>Not allowed</h1>
      <p>
        Your role can read records but not change them. Ask an administrator if you need to edit.
      </p>
    </section>,
    403,
  );

// True if the user may create and change records (administrators and editors).
export function mustEdit(c: C): boolean {
  return canEdit(c.get('user')!);
}

// Everyone the user may see, alphabetically, for the person pickers.
export async function visiblePersons(c: C): Promise<Row[]> {
  return listRows(c.env, c.get('user')!, 'person', '1=1', [], 'person_name COLLATE NOCASE', 5000);
}

/**
 * Reads a person picker (see `PersonPicker` in ui.tsx) from a submitted form.
 *
 * If a new name was typed, a person record is created and its number returned. Otherwise the
 * chosen person is returned, but only after checking the user may see them: a crafted form
 * cannot link a record to a hidden person.
 */
export async function resolvePerson(c: C, form: FormData, field: string): Promise<string | null> {
  const u = c.get('user')!;
  const picked = String(form.get(field) ?? '').trim();
  const newName = String(form.get(`${field}__new`) ?? '')
    .trim()
    .slice(0, 500);
  if (newName)
    return saveRow(c.env, u, 'person', null, { person_name: newName, confidentiality: 'n' }, {});
  if (picked && (await getRow(c.env, u, 'person', picked))) return picked;
  return null;
}

/**
 * The "Are you sure?" page before a deletion. Deleting always takes a second, deliberate step, and
 * is done by a form (POST), so a link alone can never delete anything.
 */
export const ConfirmDelete = ({
  c,
  what,
  action,
  cancel,
  extra,
}: {
  c: C;
  what: string;
  action: string;
  cancel: string;
  extra?: string;
}) => (
  <section class="card narrow">
    <h1>Delete {what}?</h1>
    <p>This cannot be undone.{extra ? ` ${extra}` : ''}</p>
    <form method="post" action={action}>
      <input type="hidden" name="_csrf" value={ctx(c).csrf} />
      <div class="actions">
        <button class="danger">Yes, delete</button>{' '}
        <a class="btn" href={cancel}>
          Keep it
        </a>
      </div>
    </form>
  </section>
);

// The documents attached to a record, limited to those the user may see.
export async function linkedDocs(c: C, e: Entity, id: string): Promise<Row[]> {
  const u = c.get('user')!;
  return listRows(
    c.env,
    u,
    'document',
    'doc_id IN (SELECT doc_id FROM doc_link WHERE entity = ? AND record = ?)',
    [e, id],
    'title COLLATE NOCASE',
  );
}
