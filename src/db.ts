import { columnsOf, ENTITIES, Entity, fieldsOf, ID, newId } from './model';

export type Env = { DB: D1Database; DOCS: R2Bucket; ASSETS: Fetcher; SETUP_TOKEN?: string };
export type User = { username: string; full_name: string | null; role: 'admin' | 'editor' | 'viewer'; lang: string; totp_secret: string | null; must_change_pw: number };
export type Row = Record<string, any>;

/**
 * Table and column names cannot be bound as SQL parameters, so the few that are
 * written into query text come only from the data model, and are checked here.
 * Values from users are always bound with ?.
 */
export function tbl(e: Entity): Entity {
  if (!(ENTITIES as string[]).includes(e)) throw new Error('Unknown table');
  return e;
}
export function col(e: Entity, name: string): string {
  if (name !== ID[e] && !columnsOf(e).includes(name)) throw new Error('Unknown column');
  return name;
}

export const isAdmin = (u: User) => u.role === 'admin';
/** The public demo account: read-only, and its password and sign-in settings cannot be changed. */
export const DEMO_USER = 'demo';
export const isDemo = (u: User | null) => u?.username === DEMO_USER;
export const canEdit = (u: User) => u.role === 'admin' || u.role === 'editor';

/**
 * SQL clause limiting rows to what this user may see. Confidential records
 * ('y') are visible to admins, to the person who created them, and to users
 * given access. Returns [clause, params]; the alias is the table alias.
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

export async function getRow(env: Env, u: User, e: Entity, id: string): Promise<Row | null> {
  const [vis, vp] = visibleClause(u, e);
  return env.DB.prepare(`SELECT * FROM ${tbl(e)} WHERE ${ID[e]} = ? AND ${vis}`).bind(id, ...vp).first<Row>();
}

export async function listRows(env: Env, u: User, e: Entity, where = '1=1', params: unknown[] = [], order = 'created_at DESC', limit = 500): Promise<Row[]> {
  const [vis, vp] = visibleClause(u, e);
  const r = await env.DB.prepare(`SELECT * FROM ${tbl(e)} WHERE (${where}) AND ${vis} ORDER BY ${order} LIMIT ${Math.min(limit, 5000)}`)
    .bind(...params, ...vp).all<Row>();
  return r.results;
}

export async function getMulti(env: Env, e: Entity, id: string): Promise<Record<string, string[]>> {
  const r = await env.DB.prepare('SELECT field, vocab FROM multi WHERE entity = ? AND record = ?').bind(e, id).all<Row>();
  const out: Record<string, string[]> = {};
  for (const m of r.results) (out[m.field] ??= []).push(m.vocab);
  return out;
}

/** Turn submitted form data into a clean record, using only known fields. */
export function readForm(e: Entity, form: FormData) {
  const values: Row = {};
  const multi: Record<string, string[]> = {};
  for (const f of fieldsOf(e)) {
    if (f.type === 'hidden' || f.type === 'document' || f.type === 'address' || f.type.startsWith('related')) continue;
    if (f.multi) { multi[f.name] = form.getAll(f.name).map(String).filter((v) => /^\d{1,14}$/.test(v)); continue; }
    if (f.type === 'location') {
      for (const k of ['latitude', 'longitude']) {
        const n = parseFloat(String(form.get(`${f.name}_${k}`) ?? ''));
        values[`${f.name}_${k}`] = Number.isFinite(n) && Math.abs(n) <= (k === 'latitude' ? 90 : 180) ? n : null;
      }
      continue;
    }
    if (f.type === 'radio' || f.type === 'checkbox') { values[f.name] = form.getAll(f.name).map(String).includes('y') ? 'y' : 'n'; continue; }
    const raw = form.get(f.name);
    let v = raw == null ? null : String(raw).trim().slice(0, 20000);
    if (v === '') v = null;
    if (v && f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) v = null;
    if (v && f.type === 'vocab' && !/^\d{1,14}$/.test(v)) v = null;
    values[f.name] = v;
  }
  return { values, multi };
}

export async function audit(env: Env, u: User | null, action: string, entity?: string, record?: string, detail?: string, ip?: string) {
  await env.DB.prepare('INSERT INTO audit_log (username, action, entity, record, detail, ip) VALUES (?,?,?,?,?,?)')
    .bind(u?.username ?? null, action, entity ?? null, record ?? null, detail ?? null, ip ?? null).run();
}

/** Insert or update one record and its multi-value terms, in one batch. */
export async function saveRow(env: Env, u: User, e: Entity, id: string | null, values: Row, multi: Record<string, string[]>, links: Row = {}): Promise<string> {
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
    stmts.push(env.DB.prepare(`INSERT INTO ${tbl(e)} (${ID[e]}, created_by${keys.map((k) => ', ' + col(e, k)).join('')}) VALUES (?, ?${keys.map(() => ', ?').join('')})`)
      .bind(recId, u.username, ...keys.map((k) => data[k])));
  } else {
    const keys = Object.keys(data);
    if (keys.length) stmts.push(env.DB.prepare(`UPDATE ${tbl(e)} SET ${keys.map((k) => `${col(e, k)} = ?`).join(', ')} WHERE ${ID[e]} = ?`).bind(...keys.map((k) => data[k]), recId));
  }
  for (const [field, vals] of Object.entries(multi)) {
    stmts.push(env.DB.prepare('DELETE FROM multi WHERE entity = ? AND record = ? AND field = ?').bind(e, recId, field));
    for (const v of new Set(vals)) stmts.push(env.DB.prepare('INSERT INTO multi (entity, record, field, vocab) VALUES (?,?,?,?)').bind(e, recId, field, v));
  }
  stmts.push(env.DB.prepare('INSERT INTO audit_log (username, action, entity, record) VALUES (?,?,?,?)').bind(u.username, isNew ? 'create' : 'update', e, recId));
  await env.DB.batch(stmts);
  return recId;
}

/** Delete a record together with everything that only makes sense with it. */
export async function deleteRow(env: Env, u: User, e: Entity, id: string) {
  const s: D1PreparedStatement[] = [];
  const del = (ent: string, where: string, ...p: unknown[]) => s.push(env.DB.prepare(`DELETE FROM ${ent} WHERE ${where}`).bind(...p));
  const delMulti = (ent: string, sub: string, ...p: unknown[]) => s.push(env.DB.prepare(`DELETE FROM multi WHERE entity = '${ent}' AND record IN (${sub})`).bind(...p));
  if (e === 'event') {
    for (const ad of ['arrest', 'killing', 'torture', 'destruction']) {
      delMulti(ad, `SELECT act_record_number FROM act WHERE event = ?`, id);
      del(ad, `${ad}_record_number IN (SELECT act_record_number FROM act WHERE event = ?)`, id);
    }
    delMulti('involvement', 'SELECT involvement_record_number FROM involvement WHERE event = ?', id);
    del('involvement', 'event = ?', id);
    delMulti('act', 'SELECT act_record_number FROM act WHERE event = ?', id);
    del('act', 'event = ?', id);
    for (const [ent, col] of [['information', 'event'], ['intervention', 'event'], ['chain_of_events', 'event'], ['chain_of_events', 'related_event']]) {
      delMulti(ent, `SELECT ${ent}_record_number FROM ${ent} WHERE ${col} = ?`, id);
      del(ent, `${col} = ?`, id);
    }
  }
  if (e === 'act') {
    for (const ad of ['arrest', 'killing', 'torture', 'destruction']) { del('multi', 'entity = ? AND record = ?', ad, id); del(ad, `${ad}_record_number = ?`, id); }
    delMulti('involvement', 'SELECT involvement_record_number FROM involvement WHERE act = ?', id);
    del('involvement', 'act = ?', id);
  }
  if (e === 'person') {
    for (const [ent, col] of [['act', 'victim'], ['involvement', 'perpetrator'], ['information', 'source'], ['information', 'related_person'], ['intervention', 'intervening_party'], ['intervention', 'victim'], ['biographic_details', 'person'], ['biographic_details', 'related_person'], ['address', 'person']]) {
      if (ent === 'act') {
        for (const ad of ['arrest', 'killing', 'torture', 'destruction']) del(ad, `${ad}_record_number IN (SELECT act_record_number FROM act WHERE victim = ?)`, id);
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
  s.push(env.DB.prepare('INSERT INTO audit_log (username, action, entity, record) VALUES (?,?,?,?)').bind(u.username, 'delete', e, id));
  await env.DB.batch(s);
}

// ---- Thesauri ----
export type Term = { vocab_number: string; label: string; level: number; parent: string | null; huri_code: string | null };
export class Vocab {
  private cache = new Map<number, Term[]>();
  private labels = new Map<string, string>();
  constructor(private env: Env, private lang: string) {}
  private col() { return this.lang === 'fr' ? 'COALESCE(fr, en)' : this.lang === 'es' ? 'COALESCE(es, en)' : 'en'; }
  async list(code: number): Promise<Term[]> {
    if (!this.cache.has(code)) {
      const r = await this.env.DB.prepare(`SELECT vocab_number, ${this.col()} AS label, level, parent, huri_code FROM vocab WHERE list_code = ? AND visible = 1 ORDER BY huri_code, term_order`).bind(code).all<Term>();
      this.cache.set(code, r.results);
      for (const t of r.results) this.labels.set(t.vocab_number, t.label);
    }
    return this.cache.get(code)!;
  }
  /** Preload labels for a set of term numbers (one query). */
  async load(nums: (string | null | undefined)[]) {
    const want = [...new Set(nums.filter((n): n is string => !!n && !this.labels.has(n)))];
    for (let i = 0; i < want.length; i += 90) {
      const chunk = want.slice(i, i + 90);
      const r = await this.env.DB.prepare(`SELECT vocab_number, ${this.col()} AS label FROM vocab WHERE vocab_number IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<Term>();
      for (const t of r.results) this.labels.set(t.vocab_number, t.label);
    }
  }
  label(n: string | null | undefined): string { return n ? this.labels.get(n) ?? n : ''; }
}

/** All values of vocab fields in some rows, for one label query. */
export function vocabNumbers(e: Entity, rows: Row[], multi: Record<string, string[]>[] = []): string[] {
  const vf = fieldsOf(e).filter((f) => f.type === 'vocab' && !f.multi).map((f) => f.name);
  const out: string[] = [];
  for (const r of rows) for (const f of vf) if (r[f]) out.push(r[f]);
  for (const m of multi) for (const v of Object.values(m)) out.push(...v);
  return out;
}

export { ID, newId };
