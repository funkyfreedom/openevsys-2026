/**
 * The data model: which kinds of record exist and which fields each one has.
 *
 * OpenEvsys follows the HURIDOCS Events methodology, "who did what to whom":
 * - an **event** is something that happened (a raid, a massacre, a period of detention);
 * - an **act** is one thing done to one victim within an event (an arrest, a killing);
 * - an **involvement** links a perpetrator to an act;
 * - **information** records who reported the event (the source);
 * - an **intervention** records who acted on the case afterwards;
 * - a **chain of events** links events to each other (one event leads to or is part of another);
 * - **arrest, killing, torture, destruction** hold extra details for an act of that type;
 * - **person** covers victims, perpetrators, sources and intervening parties alike.
 *
 * The field lists themselves are generated from the original OpenEvsys data dictionary by
 * `scripts/gen.mjs` into `model.gen.ts`, so the field names match OpenEvsys 2.2 exactly.
 * This file adds the small hand-written rules around them.
 */

import { FIELDS, LISTS } from './model.gen';
export { LISTS };

/**
 * One field of a record, as described by the original data dictionary.
 *
 * - `num`: the field number in the OpenEvsys 2.2 data dictionary
 * - `name`: the database column name
 * - `type`: how it is edited: text, textarea, date, vocab (a thesaurus term), location, and so on
 * - `list`: for vocab fields, which HURIDOCS micro-thesaurus the term comes from
 * - `multi`: the field can hold several terms; they are stored in the `multi` table
 * - `mgmt`: a management field (who entered it, when), shown apart from the content
 * - `key`: shown in lists and summaries
 */
export type Field = {
  num: string;
  name: string;
  label: string;
  type: string;
  list?: number;
  multi?: boolean;
  mgmt?: boolean;
  key?: boolean;
};
export type Entity = keyof typeof FIELDS;

// Every kind of record, in the order of the data dictionary.
export const ENTITIES = Object.keys(FIELDS) as Entity[];
export const fieldsOf = (e: Entity): Field[] => FIELDS[e] as unknown as Field[];

/**
 * The name of each table's primary key: `event_record_number`, `person_record_number`... and
 * `doc_id` for documents, as in the original.
 */
export const ID: Record<Entity, string> = Object.fromEntries(
  ENTITIES.map((e) => [e, e === 'document' ? 'doc_id' : `${e}_record_number`]),
) as Record<Entity, string>;

/**
 * How each kind of record is named on screen.
 */
export const TITLE: Record<Entity, string> = {
  event: 'Event',
  person: 'Person',
  act: 'Act',
  involvement: 'Involvement',
  information: 'Information (source)',
  intervention: 'Intervention',
  chain_of_events: 'Chain of events',
  biographic_details: 'Biographic details',
  address: 'Address',
  arrest: 'Arrest',
  killing: 'Killing',
  torture: 'Torture',
  destruction: 'Destruction',
  document: 'Document',
} as Record<Entity, string>;

/**
 * The prefix of each record number, so a number alone tells you what it is: EV-... is an event,
 * PE-... a person.
 */
export const PREFIX: Record<Entity, string> = {
  event: 'EV',
  person: 'PE',
  act: 'AC',
  involvement: 'IN',
  information: 'IF',
  intervention: 'IV',
  chain_of_events: 'CE',
  biographic_details: 'BD',
  address: 'AD',
  arrest: 'AR',
  killing: 'KI',
  torture: 'TO',
  destruction: 'DE',
  document: 'DOC',
} as Record<Entity, string>;

// Additional-detail records hang off an act and share its record number.
export const AD_TYPES = ['arrest', 'killing', 'torture', 'destruction'] as const;

// Fields that hold links to other records: the app fills them, never the form.
export const LINK_FIELDS = new Set([
  'event',
  'victim',
  'perpetrator',
  'act',
  'source',
  'intervening_party',
  'person',
  'related_person',
  'related_event',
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

/**
 * A new record number such as `EV-7KQ2M9XA`.
 *
 * The alphabet leaves out 0, 1, I and O, which are easily confused when a number is read aloud or
 * copied by hand. 8 random characters give about a trillion possibilities, so numbers do not
 * collide and cannot be guessed.
 */
export function newId(e: Entity): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const r = crypto.getRandomValues(new Uint8Array(8));
  return `${PREFIX[e]}-${Array.from(r, (b) => alphabet[b % 32]).join('')}`;
}

/**
 * A human-readable name for a record: the title of an event, the name of a person, the title of a
 * document, otherwise its number.
 */
export function displayName(e: Entity, row: Record<string, unknown> | null | undefined): string {
  if (!row) return '(missing)';
  const id = String(row[ID[e]] ?? '');
  if (e === 'event') return String(row.event_title || id);
  if (e === 'person') return String(row.person_name || id);
  if (e === 'document') return String(row.title || id);
  return id;
}
