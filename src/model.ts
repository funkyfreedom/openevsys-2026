import { FIELDS, LISTS } from './model.gen';
export { LISTS };

export type Field = {
  num: string; name: string; label: string; type: string;
  list?: number; multi?: boolean; mgmt?: boolean; key?: boolean;
};
export type Entity = keyof typeof FIELDS;

export const ENTITIES = Object.keys(FIELDS) as Entity[];
export const fieldsOf = (e: Entity): Field[] => FIELDS[e] as unknown as Field[];

export const ID: Record<Entity, string> = Object.fromEntries(
  ENTITIES.map((e) => [e, e === 'document' ? 'doc_id' : `${e}_record_number`]),
) as Record<Entity, string>;

export const TITLE: Record<Entity, string> = {
  event: 'Event', person: 'Person', act: 'Act', involvement: 'Involvement',
  information: 'Information (source)', intervention: 'Intervention',
  chain_of_events: 'Chain of events', biographic_details: 'Biographic details',
  address: 'Address', arrest: 'Arrest', killing: 'Killing', torture: 'Torture',
  destruction: 'Destruction', document: 'Document',
} as Record<Entity, string>;

export const PREFIX: Record<Entity, string> = {
  event: 'EV', person: 'PE', act: 'AC', involvement: 'IN', information: 'IF',
  intervention: 'IV', chain_of_events: 'CE', biographic_details: 'BD', address: 'AD',
  arrest: 'AR', killing: 'KI', torture: 'TO', destruction: 'DE', document: 'DOC',
} as Record<Entity, string>;

// Additional-detail records hang off an act and share its record number.
export const AD_TYPES = ['arrest', 'killing', 'torture', 'destruction'] as const;

// Fields that hold links to other records: the app fills them, never the form.
export const LINK_FIELDS = new Set([
  'event', 'victim', 'perpetrator', 'act', 'source', 'intervening_party', 'person',
  'related_person', 'related_event',
]);
// Fields the app stamps itself.
export const AUTO_FIELDS = new Set(['date_of_entry', 'entered_by', 'date_updated', 'updated_by']);

/** Every real column of an entity table (used to whitelist writes). */
export function columnsOf(e: Entity): string[] {
  const cols: string[] = [];
  for (const f of fieldsOf(e)) {
    if (f.name === ID[e] || f.multi || f.type === 'document' || f.type === 'address') continue;
    if (f.type === 'location') cols.push(`${f.name}_latitude`, `${f.name}_longitude`);
    else cols.push(f.name);
  }
  return cols;
}

export function newId(e: Entity): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const r = crypto.getRandomValues(new Uint8Array(8));
  return `${PREFIX[e]}-${Array.from(r, (b) => alphabet[b % 32]).join('')}`;
}

export function displayName(e: Entity, row: Record<string, unknown> | null | undefined): string {
  if (!row) return '(missing)';
  const id = String(row[ID[e]] ?? '');
  if (e === 'event') return String(row.event_title || id);
  if (e === 'person') return String(row.person_name || id);
  if (e === 'document') return String(row.title || id);
  return id;
}
