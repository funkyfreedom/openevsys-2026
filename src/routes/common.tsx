import type { Child } from 'hono/jsx';
import { C, ctx } from '../app';
import { canEdit, getRow, listRows, Row, saveRow, Vocab } from '../db';
import { Entity } from '../model';
import { Layout } from '../ui';

export const vocabFor = (c: C) => new Vocab(c.env, c.get('user')?.lang ?? 'en');

export const page = (c: C, title: string, body: Child, status = 200) =>
  c.html(<Layout ctx={ctx(c)} title={title}>{body}</Layout>, status as any);

export const notFound = (c: C) => c.notFound();
export const denied = (c: C) => page(c, 'Not allowed', <section class="card"><h1>Not allowed</h1><p>Your role can read records but not change them. Ask an administrator if you need to edit.</p></section>, 403);

export function mustEdit(c: C): boolean { return canEdit(c.get('user')!); }

export async function visiblePersons(c: C): Promise<Row[]> {
  return listRows(c.env, c.get('user')!, 'person', '1=1', [], 'person_name COLLATE NOCASE', 5000);
}

/** A person chosen in a picker: an existing visible person, or a new one by name. */
export async function resolvePerson(c: C, form: FormData, field: string): Promise<string | null> {
  const u = c.get('user')!;
  const picked = String(form.get(field) ?? '').trim();
  const newName = String(form.get(`${field}__new`) ?? '').trim().slice(0, 500);
  if (newName) return saveRow(c.env, u, 'person', null, { person_name: newName, confidentiality: 'n' }, {});
  if (picked && (await getRow(c.env, u, 'person', picked))) return picked;
  return null;
}

export const ConfirmDelete = ({ c, what, action, cancel, extra }: { c: C; what: string; action: string; cancel: string; extra?: string }) => (
  <section class="card narrow">
    <h1>Delete {what}?</h1>
    <p>This cannot be undone.{extra ? ` ${extra}` : ''}</p>
    <form method="post" action={action}>
      <input type="hidden" name="_csrf" value={ctx(c).csrf} />
      <div class="actions"><button class="danger">Yes, delete</button> <a class="btn" href={cancel}>Keep it</a></div>
    </form>
  </section>
);

export async function linkedDocs(c: C, e: Entity, id: string): Promise<Row[]> {
  const u = c.get('user')!;
  return listRows(c.env, u, 'document', 'doc_id IN (SELECT doc_id FROM doc_link WHERE entity = ? AND record = ?)', [e, id], 'title COLLATE NOCASE');
}
