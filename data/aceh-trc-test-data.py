"""Turn the Aceh TRC testimonies (the 2024 summary of the Findings Report by Asia Justice and Rights
with KontraS Aceh, LBH Aceh and PASKA) into OpenEvsys 2026 records.

    python3 data/aceh-trc-test-data.py

Writes data/aceh.local.sql: plain INSERT statements for the D1 database. Every fact comes from the report;
where the report gives only a year, the date is 1 January with the type "Unknown month and day".
"""
import json, os, random, string

random.seed(20261211)
ALPH = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
used = set()
def nid(prefix):
    while True:
        i = prefix + '-' + ''.join(random.choice(ALPH) for _ in range(8))
        if i not in used:
            used.add(i); return i

ME = 'daniel'; TODAY = '2026-12-11'
GROUP = 'Aceh TRC test data'
PROJECT = 'Aceh TRC Findings Report (test data)'
SQL = []
def q(v):
    if v is None: return 'NULL'
    if isinstance(v, (int, float)): return str(v)
    return "'" + str(v).replace("'", "''") + "'"
def ins(table, row):
    row = {k: v for k, v in row.items() if v is not None}
    SQL.append(f"INSERT INTO {table} ({','.join(row)}) VALUES ({','.join(q(v) for v in row.values())});")
def multi(entity, rec, field, vocabs):
    for v in vocabs or []:
        SQL.append(f"INSERT OR IGNORE INTO multi (entity,record,field,vocab) VALUES ({q(entity)},{q(rec)},{q(field)},{q(v)});")

# ---------- thesaurus terms ----------
INDONESIA = '03042400000015'
CONFIRMED = '01010000000041'
YEAR_ONLY = '03000000000048'; DAY_UNKNOWN = '02000000000048'; ESTIMATE = '01000000000048'
INDIV, FAMILY, GROUPU = '01000000000007', '02000000000007', '03000000000007'
MALE, FEMALE, SEX_UNK = '01000000000039', '02000000000039', '99000000000039'
A = {  # types of acts (list 4)
    'summary': '01010101000004', 'extrajudicial': '01010102000004', 'nonstate_kill': '01010104000004',
    'crossfire': '01010503000004', 'attempted_kill': '01010900000004', 'assault': '02010100000004',
    'death_threat_family': '02010302020004', 'death_threat': '02010302010004', 'rape': '02011101000004',
    'sexual_assault': '02011103000004', 'torture': '02011111000004', 'arrest': '03010100000004',
    'detention': '03010200000004', 'disappearance': '03010300000004', 'abduction': '03010400000004',
    'slavery': '03010600000004', 'forced_labour': '30010201000004', 'looting': '13010100000004',
    'vandalism': '13010200000004', 'destruction': '13010300000004', 'extortion': '13010400000004',
}
M = {  # methods of violence (list 5)
    'shooting_kill': '01010000000005', 'knife_kill': '01030000000005', 'beating_kill': '01020000000005',
    'beating': '03010000000005', 'rifle_butts': '03010200000005', 'punching': '03010100000005',
    'breaking_bones': '03030000000005', 'burns': '03040000000005', 'cigarette': '03040200000005',
    'rape': '03050000000005', 'rape_object': '03050200000005', 'sexual_harassment': '03060000000005',
    'sexual_threats': '03060200000005', 'electric': '03080000000005', 'strangulation': '03100000000005',
    'suspension': '03110100000005', 'naked': '03210200000005', 'blindfold': '03190400000005',
    'death_threats': '03230000000005', 'threats': '03220000000005', 'psych': '03200000000005',
    'held_military': '02030000000005', 'held_regular': '02010000000005', 'held_no_authority': '02060000000005',
    'immersion': '03090100000005',
}
PERP_TYPE = {'army': '01010300000024', 'police': '01010400000024', 'intel': '01010600000024',
             'paramilitary': '02010100000024', 'opposition': '02020000000024', 'unknown': '99000000000024',
             'corp': '21010200000024', 'prison': '01010500000024'}
DIRECT, ORDERS, SUSPECTED, PRESENT = '01010000000018', '01020000000018', '01060000000018', '01040000000018'
DEAD, INJURED_PERM, MISSING, RELEASED = '01010000000025', '01020300000025', '01030000000025', '02010000000025'
INJURED = '01020000000025'
OFFICIALS_DENY = '01020000000028'
LOC = {'home': '01010100000017', 'military_post': '03040000000017', 'military_hq': '03030000000017',
       'police': '03050000000017', 'mosque': '05070200000017', 'public': '06000000000017',
       'road': '07010000000017', 'unknown': '99000000000017', 'secret': '09050000000017'}
CH = {'pregnant': '02010100000023', 'children': '02020000000023', 'women': '02010000000023',
      'relatives': '05010100000023', 'suspected_armed': '01020200000023'}
RIGHTS = {'life': '01010000000003', 'torture': '01110000000003', 'liberty': '01080000000003', 'privacy': '01280000000003'}
VICTIM_TESTIMONY, WITNESS_TESTIMONY, INTERVIEW = '22090320090116', '23092014050116', '09142005180116'
SRC_VICTIM, SRC_RELATIVE, SRC_THIRD = '01010000000019', '02010100000019', '03000000000019'
LIKELY_RELIABLE = '02000000000042'
OCC = {'farm': '09020101000010', 'religious': '02900600000010', 'vendor': '09010102000010',
       'teacher': '02030300000010', 'fishery': '06010500000010'}
INTENT_INFO = '01000000000038'
WHEREABOUTS_DENIED = '02000000000030'
EVT_FOLLOWS = '22000000000022'; SMALLER_WITHIN = '21000000000022'

# Local geographical areas (list 63 is for local terms): districts named in the testimonies.
DISTRICTS = ['Pidie', 'Pidie Jaya', 'North Aceh', 'Lhokseumawe', 'East Aceh', 'Aceh Tamiang', 'West Aceh',
             'South Aceh', 'Aceh Besar', 'Bener Meriah', 'Central Aceh', 'Langsa']
LG = {}
for i, d in enumerate(DISTRICTS, start=1):
    huri = str(i * 10_000_000_000).zfill(12)
    LG[d] = huri + '63'
    SQL.append(f"INSERT OR REPLACE INTO vocab (vocab_number,huri_code,list_code,en,visible,term_order,level) VALUES ({q(LG[d])},{q(huri)},63,{q(d + ' (Aceh)')},1,{i},0);")

def ymd(y, m=None, d=None):
    if m and d: return f'{y}-{m:02d}-{d:02d}', None
    if m: return f'{y}-{m:02d}-01', DAY_UNKNOWN
    return f'{y}-01-01', YEAR_ONLY

common = dict(created_by=ME, date_of_entry=TODAY, entered_by=ME)

# ---------- persons ----------
PERSONS = {}
def person(key, name, unit=INDIV, sex=None, remarks=None, occupation=None, conf='n', group_desc=None, n=None, deceased=None):
    pid = nid('PE')
    ins('person', dict(person_record_number=pid, person_name=name, counting_unit=unit, sex=sex, remarks=remarks,
                       confidentiality=conf, group_description=group_desc, number_of_persons_in_group=n,
                       deceased='y' if deceased else None, record_grouping=GROUP, project_title=PROJECT, **common))
    multi('person', pid, 'occupation', occupation)
    PERSONS[key] = pid
    return pid

# Perpetrators named by the Commission (units and, where the testimony names them, individuals by initial)
person('TNI', 'Indonesian National Armed Forces (TNI), unidentified soldiers', GROUPU, remarks='Responsible for 7,645 cases according to the Commission.')
person('KOPASSUS', 'Kopassus (Army Special Forces)', GROUPU, remarks='Controlled the Rumoh Geudong post (Pidie) 1990-98 and the Rancong Post (Lhokseumawe).')
person('KOPASSUS_INDRAPURI', 'Kopassus, Indrapuri headquarters (12 soldiers)', GROUPU)
person('BRIMOB', 'Brimob (Police Mobile Brigade)', GROUPU)
person('MARINES_SE', 'Marines, Simpang Empat Marine Post (Kota Fajar)', GROUPU)
person('MARINES_112', '112 Marines (five soldiers)', GROUPU)
person('RAJAWALI', 'BKO soldiers, Rajawali Unit (40 to 60 soldiers)', GROUPU)
person('COMPANY_C', 'Army Company C ("Eagles"), Alue Garut Post', GROUPU)
person('PIONEERS', 'TNI "Pioneers" patrol (15 soldiers)', GROUPU)
person('SGI', 'SGI (Military Intelligence), Kuta Binjei base', GROUPU)
person('JIU_TANGSE', 'Joint Intelligence Unit, Tangse Post (Sub-district Military Command)', GROUPU)
person('POLICE', 'Indonesian National Police (Polri)', GROUPU)
person('GAM', 'Free Aceh Movement (GAM)', GROUPU, remarks='Responsible for 392 cases according to the Commission.')
person('MILITIA', 'Pro-Indonesian militia formed by the security forces', GROUPU)
person('MASKED', 'Unidentified masked gunmen dressed in black', GROUPU)
person('FATIGUES', 'Unidentified armed group wearing fatigues', GROUPU)
person('UNKNOWN_SOLDIERS', 'Unidentified soldiers', GROUPU)
person('PT_ARUN', 'PT Arun (local arm of ExxonMobil)', GROUPU, remarks='The secretive Kopassus Rancong Post was inside the PT Arun gas compound; the Commission saw this as showing the complicity of large corporate interests.')
person('SOLDIER_T', 'T (soldier)', INDIV, MALE)
person('CMDR_P', 'P (Kopassus commander, Rumoh Geudong)', INDIV, MALE)
person('M_RG', 'M (Rumoh Geudong)', INDIV, MALE)
person('SOLDIER_N', 'N (soldier, North Aceh post)', INDIV, MALE)
person('SOLDIER_I_C', 'I (soldier, Company C, Alue Garut Post)', INDIV, MALE)
person('SOLDIER_I_112', 'I (soldier, 112 Marines)', INDIV, MALE)
person('G', 'G (soldier who later apologised to the family)', INDIV, MALE)
person('A_BK', 'A (from Blang Keujeren, living in Sukaramai)', INDIV, MALE)
person('GAM_N', 'N (GAM member, Meureudu)', INDIV, MALE)
person('GAM_P', 'P (GAM member, Meureudu)', INDIV, MALE)
person('POLICE_T', 'T (police chief)', INDIV, MALE)
PERP_TYPES = {'TNI': 'army', 'KOPASSUS': 'army', 'KOPASSUS_INDRAPURI': 'army', 'BRIMOB': 'police', 'MARINES_SE': 'army',
              'MARINES_112': 'army', 'RAJAWALI': 'army', 'COMPANY_C': 'army', 'PIONEERS': 'army', 'SGI': 'intel',
              'JIU_TANGSE': 'intel', 'POLICE': 'police', 'GAM': 'opposition', 'MILITIA': 'paramilitary', 'MASKED': 'unknown',
              'FATIGUES': 'unknown', 'UNKNOWN_SOLDIERS': 'army', 'PT_ARUN': 'corp', 'SOLDIER_T': 'army', 'CMDR_P': 'army',
              'M_RG': 'army', 'SOLDIER_N': 'army', 'SOLDIER_I_C': 'army', 'SOLDIER_I_112': 'army', 'G': 'army',
              'A_BK': 'opposition', 'GAM_N': 'opposition', 'GAM_P': 'opposition', 'POLICE_T': 'police'}

# Sources
person('KKR', 'Aceh Truth and Reconciliation Commission (KKR Aceh)', GROUPU, remarks='Collected 5,195 victim and witness statements in 2016-2021 using the event-based "who did what to whom" methodology; its database was built on OpenEvsys. Findings Report published December 2023.')
person('AJAR', 'Asia Justice and Rights (AJAR), with KontraS Aceh, LBH Aceh and PASKA', GROUPU, remarks='Published the English summary "Peulara Damee: Nurturing Peace" (2024) used for this test data.')

# ---------- events ----------
EVENTS = {}
DOC = nid('DOC')
ins('document', dict(doc_id=DOC, title='Peulara Damèe: Nurturing Peace. Findings Report of the Aceh Truth and Reconciliation Commission (summary)',
                     creator='Asia Justice and Rights, KontraS Aceh, LBH Aceh, PASKA',
                     description='English summary of the Findings Report of the Aceh TRC, with 38 victim testimonies. Testimony numbers and victim codes follow the Commission\'s report.',
                     url='https://asia-ajar.org/justiceforpeace/wp-content/uploads/2025/02/New-Aceh-Peulara-Damee-TRC-IF-KontraS-Aceh_organized-1.pdf',
                     confidentiality='n', created_by=ME))

def event(key, title, when, desc, district, rights, conf='n', final=None, remarks=None, testifier=None, testifier_rel=SRC_RELATIVE):
    eid = nid('EV')
    d, dt = when
    fd, fdt = final if final else (None, None)
    ins('event', dict(event_record_number=eid, event_title=title, confidentiality=conf, initial_date=d, initial_date_type=dt,
                      final_date=fd, final_date_type=fdt, event_description=desc, violation_status=CONFIRMED, remarks=remarks,
                      project_title=PROJECT, record_grouping=GROUP, monitoring_status='03000000000043', **common))
    multi('event', eid, 'geographical_term', [INDONESIA])
    multi('event', eid, 'local_geographical_area', [LG[x] for x in ([district] if isinstance(district, str) else district or [])])
    multi('event', eid, 'rights_affected', [RIGHTS[r] for r in rights])
    SQL.append(f"INSERT OR IGNORE INTO doc_link (doc_id,entity,record,linked_by) VALUES ({q(DOC)},'event',{q(eid)},{q(ME)});")
    # The Commission is the source of every event; the testifier too, where there is one.
    info = nid('IF')
    ins('information', dict(information_record_number=info, event=eid, source=PERSONS['KKR'], confidentiality='n',
                            source_connection_to_information=SRC_THIRD, date_of_source_material='2023-12-01',
                            reliability_of_information=LIKELY_RELIABLE,
                            remarks='Findings Report of the Aceh TRC (published December 2023; exact day not recorded here), as summarised by AJAR with KontraS Aceh, LBH Aceh and PASKA.', **common))
    multi('information', info, 'type_of_source_material', ['14052319160116'])
    if testifier:
        info2 = nid('IF')
        ins('information', dict(information_record_number=info2, event=eid, source=testifier, confidentiality=conf,
                                source_connection_to_information=testifier_rel, reliability_of_information=LIKELY_RELIABLE,
                                remarks='Statement given to the Aceh TRC.', **common))
        multi('information', info2, 'type_of_source_material', [VICTIM_TESTIMONY if testifier_rel == SRC_VICTIM else WITNESS_TESTIMONY])
    EVENTS[key] = eid
    return eid

def act(ev, victim, kind, when=None, methods=(), perps=(), status=None, loc=None, place=None, conf=None, remarks=None,
        age=None, chars=(), final=None, phys=None, psych=None, reason=None, attribution=None, ad=None):
    aid = nid('AC')
    d, dt = when if when else (None, None)
    fd, fdt = final if final else (None, None)
    ins('act', dict(act_record_number=aid, event=EVENTS[ev], victim=victim, confidentiality=conf or 'n', type_of_act=A[kind],
                    initial_date=d, initial_date_type=dt, final_date=fd, final_date_type=fdt, exact_location=place,
                    type_of_location=LOC.get(loc), status_at_end_of_act=status, age_at_time_of_victimisation=age,
                    physical_consequences=phys, psychological_consequences=psych, stated_reason=reason, remarks=remarks, **common))
    multi('act', aid, 'method_of_violence', [M[m] for m in methods])
    multi('act', aid, 'victim_characteristics', [CH[c] for c in chars])
    multi('act', aid, 'attribution', attribution)
    for p in perps:
        key, degree = (p, DIRECT) if isinstance(p, str) else p
        iid = nid('IN')
        ins('involvement', dict(involvement_record_number=iid, perpetrator=PERSONS[key], event=EVENTS[ev], act=aid,
                                confidentiality=conf or 'n', degree_of_involvement=degree, **common))
        multi('involvement', iid, 'type_of_perpetrator', [PERP_TYPE[PERP_TYPES[key]]])
    if ad:
        kind_ad, data, mults = ad
        ins(kind_ad, dict({f'{kind_ad}_record_number': aid, 'created_by': ME}, **data))
        for f, vs in (mults or {}).items(): multi(kind_ad, aid, f, vs)
    return aid

def victim(name, sex=None, unit=INDIV, conf='n', occupation=None, remarks=None, n=None, deceased=None):
    return person(nid('k'), name, unit, sex, remarks=remarks, occupation=occupation, conf=conf, n=n, deceased=deceased)

ARR_HELD_MIL = ('arrest', {'type_of_detention': '99000000000029'}, {'whereabouts': [WHEREABOUTS_DENIED]})

# ================= Umbrella events: sites named by the Commission =================
event('RUMOH', 'Rumoh Geudong torture post, Pidie (1990 to 1998)', ymd(1990),
      'A traditional wooden house in Pidie converted into a military post and torture centre under Kopassus control from 1990 to 1998. The Commission recorded testimonies from dozens of victims tortured there. Female detainees describe being stripped naked and forced to dance to dangdut music.',
      'Pidie', ['torture', 'liberty', 'life'], final=ymd(1998))
event('RANCONG', 'Rancong Post, Lhokseumawe: Kopassus detention and torture site', ymd(1990),
      'A secretive Kopassus post inside the compound of the gas company PT Arun (a local arm of ExxonMobil), notorious as a site of arbitrary detention and torture. The Commission saw it as showing the complicity of large corporate interests in the violence.',
      'Lhokseumawe', ['torture', 'liberty'], remarks='Exact years of operation not given in the summary report.')
event('KKA', 'Simpang Kertas Kraft Aceh (KKA) killings, North Aceh, 3 May 1999', ymd(1999, 5, 3),
      'Dozens of civilians were killed on 3 May 1999 at Simpang KKA on the Medan-Banda Aceh highway. A monument bearing their names stands at the site.',
      'North Aceh', ['life'], remarks='The summary report mentions this case in a photo caption only; victims and perpetrators are not detailed there.')
act('KKA', victim('Civilians killed at Simpang KKA (dozens, named on the monument)', SEX_UNK, GROUPU), 'extrajudicial', ymd(1999, 5, 3),
    status=DEAD, loc='road', place='Simpang KKA, Medan-Banda Aceh highway', perps=[('UNKNOWN_SOLDIERS', SUSPECTED)],
    remarks='Perpetrators not identified in the summary report.')

# ================= Unlawful killings =================
w = victim('Testifier, Testimony 49 (widow, farm labourer)', FEMALE, occupation=[OCC['farm']])
event('T49', 'T49 · Summary execution of 11 civilians, Meulaboh (2002)', ymd(2002, 2, 7),
      'At dawn TNI soldiers patrolled the village, shooting anyone they suspected. Eleven people were killed and their bodies collected at the local mosque, with many others injured. Soldiers ransacked the mosque and tore up the Koran. The bodies were taken away by car; no one knows where.',
      'West Aceh', ['life', 'torture'], testifier=w)
h = victim('Husband of the testifier, Testimony 49 (farm labourer)', MALE, occupation=[OCC['farm']], deceased=True)
act('T49', h, 'summary', ymd(2002, 2, 7), ['shooting_kill'], ['TNI'], DEAD, 'mosque', 'Courtyard of the local mosque',
    remarks='Chased and shot when he went to check the situation; died on the spot.')
act('T49', victim('Ten other villagers killed, Testimony 49', SEX_UNK, GROUPU, n=10), 'summary', ymd(2002, 2, 7),
    ['shooting_kill', 'knife_kill'], ['TNI'], DEAD, 'mosque', remarks='Some were hacked in the neck and head. Bodies taken away; whereabouts unknown.')
act('T49', victim('Villagers injured in the attack, Testimony 49', SEX_UNK, GROUPU), 'assault', ymd(2002, 2, 7), [], ['TNI'], INJURED)
act('T49', victim('Congregation of the local mosque, Testimony 49', SEX_UNK, '04000000000007'), 'vandalism', ymd(2002, 2, 7), [], ['TNI'],
    loc='mosque', remarks='Mosque ransacked and the Koran torn up.')

s = victim('Testifier, Testimony 45 (child of the victim)', SEX_UNK)
event('T45', 'T45 · Abduction and killing of two civilians (1990)', ymd(1990, 10, 17),
      'An armed group wearing fatigues came to the house at night and took three people: the testifier\'s father, MNB and MI. MNB\'s body was found the next day, shot in the head and mutilated. The father\'s body was found only in 1997, in an old well in the Alue Merah area.',
      'East Aceh', ['life', 'liberty'], testifier=s, final=ymd(1997), remarks='District not stated; Alue Merah area.')
f = victim('Father of the testifier, Testimony 45', MALE, deceased=True)
act('T45', f, 'abduction', ymd(1990, 10, 17), [], ['FATIGUES'], loc='home', place="Victim's home")
act('T45', f, 'extrajudicial', ymd(1990, 10, 17), [], ['FATIGUES'], DEAD, place="Old well in CV's garden, Alue Merah",
    final=ymd(1997), remarks='Body found in 1997 together with that of NI.')
mnb = victim('MNB, Testimony 45', MALE, deceased=True)
act('T45', mnb, 'abduction', ymd(1990, 10, 17), [], ['FATIGUES'])
act('T45', mnb, 'extrajudicial', ymd(1990, 10, 18), ['shooting_kill'], ['FATIGUES'], DEAD, place='M2 garden', remarks='Found the next day, shot in the head, body mutilated.')
act('T45', victim('MI, Testimony 45', MALE), 'abduction', ymd(1990, 10, 17), [], ['FATIGUES'], remarks='Fate not stated in the testimony.')

w = victim('Testifier, Testimony 46 (widow, eight months pregnant at the time)', FEMALE)
event('T46', 'T46 · Civilian killed during forced participation in military operation, Pulo Keunari (1998)', ymd(1998),
      'Through the village leader, soldiers had the community supply ten civilians every day to take part in military operations. On the way from Pulo Keunari Military Post to Mount Cot Beurandeh the group met GAM; unarmed villagers ran and the testifier\'s husband was shot in the back and died on the spot.',
      'Pidie', ['life', 'liberty'], testifier=w)
h = victim('Husband of the testifier, Testimony 46', MALE, deceased=True)
act('T46', h, 'forced_labour', ymd(1998), [], ['TNI'], place='Pulo Keunari Military Post', loc='military_post', reason='Civilians made to accompany military operations')
act('T46', h, 'crossfire', ymd(1998), ['shooting_kill'], [('TNI', SUSPECTED), ('GAM', SUSPECTED)], DEAD, place='Mount Cot Beurandeh',
    remarks='The testifier does not know whether soldiers or GAM fired the shot.')

w = victim('Testifier, Testimony 51 (widow of M)', FEMALE)
event('T51', 'T51 · Detention, torture and killing of M, Indrapuri (2003)', ymd(2003),
      'M was taken from his home at 6am and held for three days and nights at the Indrapuri Kopassus headquarters. Brought back to the village, he was half-buried alive and villagers were told to throw dirt at him. After he was lifted out by the landowner, soldiers told him to run and shot him about 50 metres from his house.',
      'Aceh Besar', ['life', 'torture', 'liberty'], testifier=w)
m = victim('M, Testimony 51', MALE, deceased=True)
act('T51', m, 'detention', ymd(2003), ['held_military'], ['KOPASSUS_INDRAPURI'], loc='military_hq', place='Indrapuri Kopassus headquarters', remarks='Held three days and three nights.')
act('T51', m, 'torture', ymd(2003), ['psych'], ['KOPASSUS_INDRAPURI'], place='Village', remarks='Half-buried alive; villagers forced to throw dirt at him.')
act('T51', m, 'extrajudicial', ymd(2003), ['shooting_kill'], ['KOPASSUS_INDRAPURI'], DEAD, 'home', 'About 50 metres behind his house',
    remarks='Told to run, then shot. "The perpetrators were 12 Kopassus from Indrapuri."')

w = victim('Testifier, Testimony 54 (mother, eyewitness)', FEMALE)
event('T54', 'T54 · Summary killing of three young men for breaking curfew (1990)', ymd(1990),
      'The army arrested the testifier\'s 20-year-old son while he was guarding the night post. The next morning villagers were called to the mosque, where soldier T shot him in the head in front of his mother, then shot MG and NU from Timur Village.',
      'Pidie', ['life', 'liberty'], testifier=w, testifier_rel=SRC_RELATIVE)
son = victim('Son of the testifier, Testimony 54 (20, night-post guard)', MALE, deceased=True)
act('T54', son, 'arrest', ymd(1990), [], ['TNI'], place='Night guard post', reason='Breaking curfew')
act('T54', son, 'summary', ymd(1990), ['shooting_kill'], ['SOLDIER_T', 'TNI'], DEAD, 'mosque', 'In front of the village mosque', age='20')
act('T54', victim('MG, Testimony 54', MALE, deceased=True), 'summary', ymd(1990), ['shooting_kill'], [('SOLDIER_T', SUSPECTED), 'TNI'], DEAD, 'mosque')
act('T54', victim('NU (Timur Village), Testimony 54', MALE, deceased=True), 'summary', ymd(1990), ['shooting_kill'], [('SOLDIER_T', SUSPECTED), 'TNI'], DEAD, 'mosque')

s = victim('Testifier, Testimony 59 (sibling of the victim)', SEX_UNK)
event('T59', 'T59 · Killing of I bin Sl, imam and coffee farmer, by militia (2000)', ymd(2000),
      'I bin Sl, an imam at the local mosque who also farmed coffee, was attacked with an axe on the road while returning from his farm in Takengon. His family believes he was killed by a militia formed by the security forces, on suspicion of being part of GAM, although he was not involved.',
      ['Bener Meriah', 'Central Aceh'], ['life'], testifier=s)
act('T59', victim('I bin Sl, Testimony 59 (imam and coffee farmer)', MALE, occupation=[OCC['religious'], OCC['farm']], deceased=True),
    'nonstate_kill', ymd(2000), ['knife_kill'], ['MILITIA'], DEAD, 'road', 'Road from the coffee farm, Takengon', reason='Suspected of being part of GAM')

s = victim('Testifier, Testimony 62 (child of AR)', SEX_UNK)
event('T62', 'T62 · Killing of AR by GAM, Wih Pesam (1998)', ymd(1998),
      'AR, the village water regulator and head of the local Pancasila Youth, refused to join GAM. Days later two or three men came to his home during his son\'s circumcision celebrations and shot him in the chest and abdomen. Before dying he named the shooter as A from Blang Keujeren. GAM later threatened to kill the family if they testified.',
      'Bener Meriah', ['life'], testifier=s)
act('T62', victim('AR, Testimony 62 (village water regulator)', MALE, deceased=True), 'nonstate_kill', ymd(1998), ['shooting_kill'],
    ['A_BK', 'GAM'], DEAD, 'home', "Victim's home", reason='Refused to join GAM')
act('T62', s, 'death_threat_family', ymd(1998), ['death_threats'], ['GAM'], remarks='Threatened with death if the family testified to the police.')

w = victim('Testifier, Testimony 64 (widow)', FEMALE)
event('T64', 'T64 · Persecution and killing of an alleged informer (cuak), Ulee Glee and Meureudu (1990 to 1999)', ymd(1990),
      'The testifier\'s husband, a former GAM member, was arrested by Kopassus in 1990 and returned home in his underwear. In 1998 GAM accused him of being an informer, ransacked the house and a crowd marched on it. He hid for months and was killed by N and P on 22 March 1999 at the guard post of Gampong Meunasah Kulam.',
      'Pidie Jaya', ['life', 'liberty'], testifier=w, final=ymd(1999, 3, 22))
h = victim('Husband of the testifier, Testimony 64 (woodcutter)', MALE, deceased=True)
act('T64', h, 'arrest', ymd(1990), [], ['KOPASSUS'], RELEASED, 'military_post', 'Kopassus post, Ulee Glee')
act('T64', w, 'vandalism', ymd(1998), [], ['GAM'], loc='home', remarks='Home ransacked while she was pregnant with her second child.')
act('T64', h, 'nonstate_kill', ymd(1999, 3, 22), [], ['GAM_N', 'GAM_P', 'GAM'], DEAD, 'public', 'Guard post, Gampong Meunasah Kulam, Beuracan, Meureudu', reason='Accused of being an informer (cuak)')

w = victim('Testifier, Testimony 65 (widow)', FEMALE)
event('T65', 'T65 · Massacre of seven plantation workers, Alur Nirih (2001)', ymd(2001),
      'Masked men in black came to the house at night asking the testifier\'s husband, a tractor driver, for help. He and six other workers were taken, tied, blindfolded and shot from behind one by one. One, M, survived by pretending to faint. The bodies were dumped in the Raya River in Tanah Lapang.',
      'East Aceh', ['life'], testifier=w, remarks='Day given as "the 17th", month not stated.')
act('T65', victim('Husband of the testifier, Testimony 65 (tractor driver)', MALE, deceased=True), 'summary', ymd(2001),
    ['shooting_kill', 'blindfold'], ['MASKED'], DEAD, place='Afdeeling 4, Alur Nirih plantation')
act('T65', victim('Five other plantation workers killed, Testimony 65', MALE, GROUPU, n=5), 'summary', ymd(2001), ['shooting_kill', 'blindfold'], ['MASKED'], DEAD)
act('T65', victim('M, survivor, Testimony 65', MALE, remarks='Later sent home to Pekanbaru; reported to have died of depression.'), 'attempted_kill', ymd(2001),
    ['blindfold'], ['MASKED'], psych='Severe trauma after the incident.')

# ================= Enforced disappearances =================
r = victim('R bint I, Testimony 67 (61, farmer)', FEMALE, occupation=[OCC['farm']])
event('T67', 'T67 · Enforced disappearance of a former GAM member at Rumoh Geudong (1997)', ymd(1997),
      'After her husband came down from the mountains he was taken to Rumoh Geudong and questioned about the location of GAM bases. His family never heard from him again and does not know where his body or grave is.',
      'Pidie', ['life', 'liberty', 'torture'], testifier=r)
act('T67', victim('Husband of R bint I, Testimony 67', MALE), 'disappearance', ymd(1997), ['held_military'], ['KOPASSUS'], MISSING, 'military_post', 'Rumoh Geudong',
    chars=['suspected_armed'], reason='Questioned about GAM bases', ad=ARR_HELD_MIL)

w = victim('Testifier, Testimony 68', FEMALE)
event('T68', 'T68 · Enforced disappearance of A and the testifier\'s husband, Lamlo (1990)', ymd(1990),
      'The testifier\'s father A was taken from Lamlo Post to Mount Blang Pandak to fight and never returned. Around 1990 she was ordered to report to Lamlo Post, where soldiers suspected her husband of being GAM; the military found him and he never returned.',
      'Pidie', ['liberty', 'life'], testifier=w)
act('T68', victim('A (father of the testifier), Testimony 68', MALE), 'disappearance', ymd(1990), [], ['TNI'], MISSING, 'military_post', 'Lamlo Post / Mount Blang Pandak',
    remarks='Taken by the military to fight; presumed dead.')
act('T68', victim('Husband of the testifier, Testimony 68', MALE), 'disappearance', ymd(1990), [], ['TNI'], MISSING, chars=['suspected_armed'])

s = victim('Testifier, Testimony 69 (sibling of S)', SEX_UNK)
event('T69', 'T69 · Enforced disappearance of S, Simpang Lhee (2000)', ymd(2000),
      'Soldiers took S\'s identity card at a kiosk and told him to report the next day. He reported at 2pm with RBT and never returned. Soldiers denied holding him; weeks later a helper said he had been moved at night. A soldier, G, later admitted hitting him and taking him to Kuala Simpang. Workers there said he was badly beaten.',
      'Aceh Tamiang', ['liberty', 'torture', 'life'], testifier=s)
sv = victim('S, Testimony 69', MALE)
act('T69', sv, 'disappearance', ymd(2000), ['held_military'], ['TNI', 'G'], MISSING, 'military_post', 'Military post, then Kuala Simpang',
    attribution=[OFFICIALS_DENY], reason='Reported as GAM by an informer', ad=ARR_HELD_MIL)
act('T69', sv, 'torture', ymd(2000), ['beating'], ['G', 'TNI'])

c = victim('Child of Mul, Testimony 71', SEX_UNK)
event('T71', 'T71 · Enforced disappearance of Mul, Simpang Empat, Kota Fajar (2002)', ymd(2002),
      'Residents said Mul was taken to the Simpang Empat Marine Post in North Kluet. Soldiers told the family and the village official he was not there. The family sold property to pay for information; some said he was taken to Java or moved from post to post.',
      'South Aceh', ['liberty', 'life'], testifier=c)
act('T71', victim('Mul, Testimony 71', MALE), 'disappearance', ymd(2002), [], ['MARINES_SE'], MISSING, 'military_post', 'Simpang Empat Marine Post, Kota Fajar',
    attribution=[OFFICIALS_DENY], ad=ARR_HELD_MIL)

s = victim('Testifier, Testimony 73 (sibling of K)', SEX_UNK)
event('T73', 'T73 · Arrest and enforced disappearance of K (2002)', ymd(2002),
      'K was delivering fish on a motorcycle with three friends when BKO soldiers of the Rajawali Unit arrested him at Koramil Trieng Meuduro Baroh. He was held for several days, then taken to Tapaktuan in a military vehicle. The Kodim told the family nothing.',
      'South Aceh', ['liberty', 'life'], testifier=s)
k = victim('K, Testimony 73', MALE, occupation=[OCC['fishery']])
act('T73', k, 'arrest', ymd(2002), [], ['RAJAWALI'], place='Koramil Trieng Meuduro Baroh', loc='military_hq')
act('T73', k, 'disappearance', ymd(2002), ['held_military'], ['RAJAWALI'], MISSING, place='Taken to Tapaktuan', ad=ARR_HELD_MIL)

s = victim('Testifier, Testimony 74 (sibling of I bin A)', SEX_UNK)
event('T74', 'T74 · Enforced disappearance of I bin A, Trienggadeng (1990)', ymd(1990),
      'The whole village of Tamphui Kami was lined up at the mosque. I bin A, 22, arrived late and stood with his hands on his waist; soldiers took him to the Ubit mosque and that evening to the Trienggadeng Koramil headquarters. He never returned. His parents died of heart attacks a year later.',
      'Pidie Jaya', ['liberty', 'life'], testifier=s)
ib = victim('I bin A, Testimony 74', MALE)
act('T74', ib, 'arrest', ymd(1990), [], ['TNI'], loc='mosque', place='Ubit mosque', age='22')
act('T74', ib, 'disappearance', ymd(1990), ['held_military'], ['TNI'], MISSING, 'military_hq', 'Trienggadeng Koramil headquarters', age='22',
    psych='His parents both had heart attacks and died a year later.', ad=ARR_HELD_MIL)

w = victim('Testifier, Testimony 79 (wife)', FEMALE)
event('T79', 'T79 · Enforced disappearance of a building-materials vendor, Lamlo (1990)', ymd(1990),
      'Ten armed men in military uniform took the testifier\'s sick husband from home at 6am to a mosque where others suspected of GAM links were gathered. Brimob officers loaded them into a vehicle to the Task Force Post in Lamlo. Some, including J, I, H and R, were released; he was not. Her report to the authorities brought nothing.',
      'Pidie', ['liberty', 'life'], testifier=w)
act('T79', victim('Husband of the testifier, Testimony 79 (building-materials vendor)', MALE, occupation=[OCC['vendor']]), 'disappearance', ymd(1990),
    ['held_military'], ['BRIMOB', ('TNI', PRESENT)], MISSING, 'military_post', 'Task Force Post, Lamlo', ad=ARR_HELD_MIL)
act('T79', victim('J, I, H and R, Testimony 79', MALE, GROUPU, n=4), 'arrest', ymd(1990), [], ['BRIMOB'], RELEASED, 'military_post', 'Task Force Post, Lamlo')

w = victim('Testifier, Testimony 82 (wife, three months pregnant)', FEMALE)
event('T82', 'T82 · Enforced disappearance of the testifier\'s husband, Pasie Raja (2000)', ymd(2000, 3, 8),
      'On 8 March 2000 the husband left by bicycle to visit M at Gampong Lhok Sialang Rayeuk and never came home. The family suspects he was kidnapped by GAM on the way back, since there were no security-force posts in the area at the time.',
      'South Aceh', ['liberty', 'life'], testifier=w)
act('T82', victim('Husband of the testifier, Testimony 82', MALE), 'disappearance', ymd(2000, 3, 8), [], [('GAM', SUSPECTED)], MISSING, 'road',
    'Road from Gampong Lhok Sialang Rayeuk, Pasie Raja')

# ================= Sexual violence (confidential) =================
CONF = 'y'
v = victim('Testifier, Testimony 9 (woman detainee)', FEMALE, conf=CONF)
event('T9', 'T9 · Torture and sexual humiliation of seven women, Tangse and Rumoh Geudong (1990)', ymd(1990),
      'Soldiers looking for the testifier\'s husband burned her house and six other houses of GAM members. She and six other women were taken to the Tangse Koramil office, questioned and held immersed in water up to the neck for an hour. At Rumoh Geudong she was tortured with electric shocks, stripped and forced to dance naked in front of other prisoners, and made to play the bride in a mock wedding.',
      'Pidie', ['torture', 'liberty', 'privacy'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM)
act('T9', v, 'destruction', ymd(1990), ['burns'], ['TNI'], loc='home', remarks='House burned.', conf=CONF)
act('T9', victim('Families of six GAM members whose houses were burned, Testimony 9', SEX_UNK, FAMILY, conf=CONF), 'destruction', ymd(1990), [], ['TNI'], loc='home', conf=CONF)
act('T9', victim('Six other women detainees, Testimony 9', FEMALE, GROUPU, conf=CONF, n=6), 'torture', ymd(1990), ['immersion'], ['TNI'],
    place='Tangse Koramil office', loc='military_hq', chars=['women', 'relatives'], conf=CONF)
act('T9', v, 'torture', ymd(1990), ['immersion', 'electric', 'naked', 'sexual_harassment', 'beating'], ['TNI', 'KOPASSUS'], RELEASED, 'military_post',
    'Tangse Koramil office, then Rumoh Geudong', chars=['women', 'relatives'], conf=CONF, ad=('torture', {}, {'intent': [INTENT_INFO, '04000000000038']}))

v = victim('Women prisoners at the Tangse Post, Testimony 33', FEMALE, GROUPU, conf=CONF)
event('T33', 'T33 · Sexual violence against female detainees, Tangse Post (1990)', ymd(1990),
      'During the fasting month, women prisoners at the Tangse Post of the Joint Intelligence Unit were forced into degrading sexual acts.',
      'Pidie', ['torture'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM)
act('T33', v, 'torture', ymd(1990), ['sexual_harassment', 'psych'], ['JIU_TANGSE'], loc='military_post', place='Tangse Post, Joint Intelligence Unit', chars=['women'], conf=CONF)

v = victim('Testifier, Testimony 34 (woman detainee, eight months pregnant)', FEMALE, conf=CONF)
event('T34', 'T34 · Rape and torture of a pregnant detainee at Rumoh Geudong (1990)', ymd(1990),
      'Questioned about her husband, the testifier was taken to Rumoh Geudong, stripped by four Kopassus members and raped with a gun. Soldiers threatened to burn her alive and to parade her naked, and hung her by the neck from a beam.',
      'Pidie', ['torture'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM)
act('T34', v, 'rape', ymd(1990), ['rape_object', 'naked', 'suspension', 'death_threats'], ['KOPASSUS'], RELEASED, 'military_post', 'Rumoh Geudong',
    chars=['women', 'pregnant', 'relatives'], conf=CONF, reason='Questioned about her husband', ad=('torture', {}, {'intent': [INTENT_INFO]}))

v = victim('Testifier, Testimony 29 (mother of a GAM member)', FEMALE, conf=CONF)
event('T29', 'T29 · Torture and sexual humiliation of six older women (1992)', ymd(1992),
      'Accused of giving food to GAM, the testifier, whose son was a GAM member, was taken from home, immersed in an irrigation canal, beaten and stripped naked. Five other women were stripped in separate places; only she and N bin T (P) are still alive.',
      None, ['torture'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM, remarks='District not stated.')
act('T29', v, 'torture', ymd(1992), ['immersion', 'beating', 'naked'], ['TNI'], INJURED_PERM, place='Irrigation canal', chars=['women', 'relatives'],
    phys='Still sick from the torture.', conf=CONF, reason='Accused of giving food to GAM')
act('T29', victim('Five other women including N bin T (P), Testimony 29', FEMALE, GROUPU, conf=CONF, n=5), 'sexual_assault', ymd(1992), ['naked'], ['TNI'],
    chars=['women'], conf=CONF, remarks='Three of them have since died.')

v = victim('R, Testimony 36 (woman detainee, Nisam)', FEMALE, conf=CONF)
event('T36', 'T36 · Rape of R, a female detainee, Nisam (2001)', ymd(2001),
      'R was held captive for three days; each night soldiers tied her and five of them raped her until she lost consciousness. She was then ordered to report every day for a month.',
      'North Aceh', ['torture', 'liberty'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM)
act('T36', v, 'detention', ymd(2001), ['held_military'], ['TNI'], RELEASED, 'military_post', 'Nisam', conf=CONF, remarks='Held three days, then compelled to report daily for one month.')
act('T36', v, 'rape', ymd(2001), ['rape'], ['TNI'], RELEASED, 'military_post', 'Nisam', chars=['women'], conf=CONF,
    psych='Insomnia, headaches, avoids people; haunted by the faces of the perpetrators.')

v = victim('Testifier, Testimony 30 (male detainee)', MALE, conf=CONF)
event('T30', 'T30 · Torture and sexual violence against a male detainee (2002)', ymd(2002),
      'Interrogated by the military to make him confess to being GAM, the testifier was beaten and punched in the chest, then stripped and threatened with genital mutilation. He maintained he was an ordinary citizen.',
      None, ['torture'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM, remarks='District not stated.')
act('T30', v, 'torture', ymd(2002), ['punching', 'naked', 'sexual_threats'], ['TNI'], conf=CONF, chars=['suspected_armed'], reason='To force a confession of GAM membership',
    ad=('torture', {}, {'intent': [INTENT_INFO]}))

v = victim('Testifier, Testimony 32 (male detainee)', MALE, conf=CONF)
event('T32', 'T32 · Torture and sexual crimes against a male detainee, Ulee Glee and Rancong Post (2002)', ymd(2002),
      'Questioned about weapons, the testifier was tied, suspended by the feet and beaten unconscious, then held four days in Ulee Glee under daily torture, including sexual torture. At the Rancong Post he was beaten, given electric shocks and subjected to degrading sexual acts almost every night.',
      ['Pidie Jaya', 'Lhokseumawe'], ['torture', 'liberty'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM)
act('T32', v, 'torture', ymd(2002), ['suspension', 'beating', 'sexual_harassment'], ['TNI'], place='Ulee Glee', conf=CONF, ad=('torture', {}, {'intent': [INTENT_INFO]}))
act('T32', v, 'torture', ymd(2002), ['beating', 'electric', 'sexual_harassment', 'psych'], ['KOPASSUS', ('PT_ARUN', SUSPECTED)], loc='secret',
    place='Rancong Post, inside the PT Arun compound, Lhokseumawe', conf=CONF)

v = victim('Testifier, Testimony 42 (woman, 25)', FEMALE, conf=CONF)
event('T42', 'T42 · Sexual slavery of a 25-year-old woman during mandatory reporting, North Aceh', ymd(2000),
      'Ordered to report to an army post, first three times a day for three months and in all for eight months, the testifier was sexually abused and raped by soldiers each time, including repeatedly by a soldier named N, in a room next to the torture room.',
      'North Aceh', ['torture', 'liberty'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM,
      remarks='Year not given in the summary; recorded as 2000 (estimate). Duration eight months.')
act('T42', v, 'slavery', (f'2000-01-01', ESTIMATE), ['rape', 'sexual_harassment', 'threats'], ['SOLDIER_N', 'TNI'], loc='military_post', place='Army post, North Aceh',
    chars=['women'], age='25', conf=CONF, remarks='Eight months of compulsory reporting with sexual abuse at every visit.')

v1 = victim('Testifier, Testimony 35 (woman, Alue Papeun)', FEMALE, conf=CONF)
event('T35', 'T35 · Rape of two female detainees, Alue Papeun, Nisam (2002)', ymd(2002),
      'Accused of cooking and delivering rice for GAM while reporting to the army post, the testifier was tied, kicked until her leg broke, and raped with another woman from her village by the same two soldiers.',
      'North Aceh', ['torture'], conf=CONF, testifier=v1, testifier_rel=SRC_VICTIM)
act('T35', v1, 'rape', ymd(2002), ['rape', 'breaking_bones'], ['TNI'], INJURED_PERM, 'military_post', 'Sub-district Command office, Alue Papeun, Nisam',
    chars=['women'], phys='Broken leg; lasting incontinence.', conf=CONF, reason='Accused of cooking for GAM')
act('T35', victim('Second woman from the testifier\'s village, Testimony 35', FEMALE, conf=CONF), 'rape', ymd(2002), ['rape'], ['TNI'], loc='military_post', chars=['women'], conf=CONF)

v = victim('Testifier, Testimony 43 (woman, four months pregnant)', FEMALE, conf=CONF)
event('T43', 'T43 · Rape of two women by unknown soldiers in their home (2000)', ymd(2000),
      'At night soldiers checked identity cards at the testifier\'s parents\' house, locked her father in a room, tied her husband to a pillar and raped her in front of them. Other soldiers raped L and sexually assaulted several other women. They took money and jewellery and threatened the family into silence.',
      None, ['torture', 'privacy'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM, remarks='District not stated.')
act('T43', v, 'rape', ymd(2000), ['rape', 'threats'], ['UNKNOWN_SOLDIERS'], loc='home', place="Parents' house", chars=['women', 'pregnant'], conf=CONF,
    psych='Severely traumatised; still afraid of anyone in a camouflage shirt.')
act('T43', victim('L, Testimony 43', FEMALE, conf=CONF), 'rape', ymd(2000), ['rape'], ['UNKNOWN_SOLDIERS'], loc='home', chars=['women'], conf=CONF)
act('T43', victim('Several other women, Testimony 43', FEMALE, GROUPU, conf=CONF), 'sexual_assault', ymd(2000), ['sexual_harassment'], ['UNKNOWN_SOLDIERS'], chars=['women'], conf=CONF)
act('T43', v, 'looting', ymd(2000), [], ['UNKNOWN_SOLDIERS'], loc='home', remarks='Money and jewellery taken.', conf=CONF)

v = victim('M, Testimony 41', FEMALE, conf=CONF)
event('T41', 'T41 · Repeated rapes of M by Company C soldiers (2002)', ymd(2002),
      'M was raped in her home by soldier I of Company C, Alue Garut Post, who accused her of being GAM and threatened to shoot her. Two months later another soldier sexually assaulted her in her home and threatened to shoot her and her child.',
      None, ['torture', 'privacy'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM, remarks='The testimony refers to an earlier rape a month before by a member of Company C.')
act('T41', v, 'rape', ymd(2002), ['rape', 'death_threats'], ['SOLDIER_I_C', 'COMPANY_C'], loc='home', chars=['women', 'suspected_armed'], conf=CONF)
act('T41', v, 'sexual_assault', ymd(2002), ['sexual_harassment', 'death_threats'], ['COMPANY_C'], loc='home', chars=['women'], conf=CONF,
    remarks='Two months after the rape; threatened to shoot her and her child.')

v = victim('Testifier, Testimony 17 (woman)', FEMALE, conf=CONF)
event('T17', 'T17 · Torture and sexual violence against a woman in her home (2003)', ymd(2003),
      'Five soldiers of the 112 Marines came to the testifier\'s house; two interrogated her about GAM members in turn while the others guarded the doors. She was strangled, beaten, sexually violated with objects, cut with a knife and burned, mostly by a soldier named I.',
      None, ['torture'], conf=CONF, testifier=v, testifier_rel=SRC_VICTIM, remarks='District not stated.')
act('T17', v, 'torture', ymd(2003), ['strangulation', 'beating', 'rape_object', 'cigarette', 'burns'], ['SOLDIER_I_112', 'MARINES_112'], loc='home', chars=['women'], conf=CONF,
    reason='Interrogation about GAM members', ad=('torture', {}, {'intent': [INTENT_INFO]}))

w = victim('Testifier, Testimony 37 (witness)', FEMALE, conf=CONF)
event('T37', 'T37 · Rape of A, a 14-year-old girl, and of M (2002)', ymd(2002),
      'A group of about 20 soldiers accused two girls picking nutmeg in a garden of being "GAM bandits"; A, aged 14, and M were raped.',
      None, ['torture'], conf=CONF, testifier=w, testifier_rel=SRC_VICTIM, remarks='Details are kept to a minimum in this record. District not stated.')
act('T37', victim('A, Testimony 37 (girl, 14)', FEMALE, conf=CONF), 'rape', ymd(2002), ['rape'], [('COMPANY_C', SUSPECTED), 'UNKNOWN_SOLDIERS'], chars=['children', 'women'], age='14', conf=CONF)
act('T37', victim('M, Testimony 37', FEMALE, conf=CONF), 'rape', ymd(2002), ['rape'], [('COMPANY_C', SUSPECTED), 'UNKNOWN_SOLDIERS'], chars=['women'], conf=CONF)

# ================= Torture =================
mv = victim('M, Testimony 10', MALE)
event('T10', 'T10 · Detention and torture of M, Krueng Tuan, East Aceh (1990)', ymd(1990),
      'Detained for a month where the military operation was conducted, M was beaten daily, his back broken with a wooden plank, stripped and burned with melted plastic, and thrown into a muddy pool. He has been unable to work for nearly 25 years. A fellow detainee, Z, died.',
      'East Aceh', ['torture', 'liberty'], testifier=mv, testifier_rel=SRC_VICTIM)
act('T10', mv, 'detention', ymd(1990), ['held_military'], ['TNI'], RELEASED, place='Krueng Tuan', remarks='One month.')
act('T10', mv, 'torture', ymd(1990), ['beating', 'breaking_bones', 'burns', 'naked', 'punching'], ['TNI'], INJURED_PERM, place='Krueng Tuan',
    phys='Broken bones and burn scars; unable to work for nearly 25 years.', ad=('torture', {}, {'medical_attention': ['02030000000037']}))

tv = victim('Testifier, Testimony 3 (religious teacher)', MALE, occupation=[OCC['religious']])
event('T3', 'T3 · Torture of a religious teacher at Rumoh Geudong (1998)', ymd(1998),
      'A GAM sympathiser who had once given rice to a GAM member, the testifier was beaten with iron rods by M, had his feet crushed with a beam by Kopassus Commander P, was stripped and electrocuted, and was humiliated in the pond behind Rumoh Geudong while fasting.',
      'Pidie', ['torture'], testifier=tv, testifier_rel=SRC_VICTIM)
act('T3', tv, 'torture', ymd(1998), ['beating', 'breaking_bones', 'electric', 'naked', 'psych'], ['CMDR_P', 'M_RG', 'KOPASSUS'], INJURED_PERM, 'military_post', 'Rumoh Geudong',
    phys='Deformed body, punctured ankles, scars on the back.', reason='Gave rice to a GAM member')

wv = victim('Testifier, Testimony 4 (woman)', FEMALE)
event('T4', 'T4 · Torture of a woman and her children at Rumoh Geudong and Pintu Satu (1998)', ymd(1998),
      'Kopassus questioned the testifier about her husband and weapons for two days and nights at Rumoh Geudong, beating her with a wooden beam and bamboo while her two crying children were picked up and thrown. Days after release she and her sister-in-law were taken at night to Pintu Satu, where she was held 21 days and electrocuted to unconsciousness.',
      'Pidie', ['torture', 'liberty'], testifier=wv, testifier_rel=SRC_VICTIM)
act('T4', wv, 'torture', ymd(1998), ['beating', 'rifle_butts'], ['KOPASSUS'], RELEASED, 'military_post', 'Rumoh Geudong (TSU post)', chars=['women', 'relatives'],
    reason='Questioned about her husband and weapons', ad=('torture', {}, {'intent': [INTENT_INFO]}))
act('T4', victim('Two children of the testifier, Testimony 4', SEX_UNK, GROUPU, n=2), 'assault', ymd(1998), [], ['KOPASSUS'], loc='military_post', place='Rumoh Geudong', chars=['children'],
    remarks='Picked up and thrown while their mother was beaten.')
act('T4', wv, 'torture', ymd(1998), ['electric', 'beating', 'held_no_authority'], ['KOPASSUS'], RELEASED, 'military_post', 'Pintu Satu post', remarks='Held 21 days.')
act('T4', victim('Sister-in-law of the testifier, Testimony 4', FEMALE), 'detention', ymd(1998), ['held_military'], ['KOPASSUS'], loc='military_post', place='Pintu Satu post', chars=['relatives'])

tv = victim('Testifier, Testimony 6 (villager on night watch)', MALE)
event('T6', 'T6 · Torture of five residents of Sungai Pauh (2000)', ymd(2000),
      'Fifteen soldiers known as "Pioneers" questioned five villagers on night watch about GAM. Three soldiers beat them with gun butts on the forehead, chest and mouth until they could not get up.',
      'Langsa', ['torture'], testifier=tv, testifier_rel=SRC_VICTIM)
act('T6', tv, 'torture', ymd(2000), ['rifle_butts'], ['PIONEERS'], INJURED, 'public', 'Village patrol post, Sungai Pauh', phys='Broken teeth, torn lips, chest pain. Treated with village medicine.',
    ad=('torture', {}, {'medical_attention': ['02030000000037'], 'intent': [INTENT_INFO]}))
act('T6', victim('Four other villagers on night watch, Testimony 6', MALE, GROUPU, n=4), 'torture', ymd(2000), ['rifle_butts'], ['PIONEERS'], INJURED, 'public', 'Village patrol post, Sungai Pauh')

s = victim('Testifier, Testimony 27 (child of the victim)', SEX_UNK)
event('T27', 'T27 · Abduction, torture and killing of a retired teacher by GAM, Bukit Cot Mancang (2002), and extortion of his widow (2003)', ymd(2002),
      'Fifteen GAM members took the testifier\'s sick father, about 65, a retired civil-servant teacher, from home at midnight, accusing him of being a spy (cuak). He was burned with cigarettes and shot in the mouth; his body was left on the road. In 2003 GAM forced his widow to pay Rp 30 million under threat of shooting her children and burning the house.',
      None, ['life', 'torture'], testifier=s, final=ymd(2003))
fa = victim('Father of the testifier, Testimony 27 (retired civil-servant teacher, about 65)', MALE, occupation=[OCC['teacher']], deceased=True)
act('T27', fa, 'abduction', ymd(2002), [], ['GAM'], loc='home', age='65', reason='Accused of being a spy (cuak)')
act('T27', fa, 'torture', ymd(2002), ['cigarette'], ['GAM'], place='Kulam mosque, Bukit Cot Mancang', loc='mosque')
act('T27', fa, 'nonstate_kill', ymd(2002), ['shooting_kill'], ['GAM'], DEAD, 'road', 'Highway across from the market')
mo = victim('Widow of the victim, Testimony 27', FEMALE)
act('T27', mo, 'extortion', ymd(2003), ['death_threats'], ['GAM'], psych='Mental breakdown, then a stroke; paralysed for a year.',
    remarks='Forced to pay Rp 30 million, selling her gold and cows; GAM threatened to shoot her children and burn the house.')

tv = victim('Testifier, Testimony 13 (younger brother of a GAM member)', MALE)
event('T13', 'T13 · Torture of a GAM member\'s younger brother, Kuta Binjei (2004)', ymd(2004),
      'About eight SGI soldiers arrested the testifier at home during a party because they could not find his brother, a GAM member. At the SGI base in Kuta Binjei two SGI members tortured him for two days and nights; he was then detained for two months, accused of GAM membership.',
      'East Aceh', ['torture', 'liberty'], testifier=tv, testifier_rel=SRC_VICTIM)
act('T13', tv, 'arrest', ymd(2004), [], ['SGI'], loc='home', chars=['relatives'], reason='His brother was a GAM member')
act('T13', tv, 'torture', ymd(2004), ['beating', 'breaking_bones'], ['SGI'], place='SGI base, Kuta Binjei', loc='military_post', ad=('torture', {}, {'intent': [INTENT_INFO]}))
act('T13', tv, 'detention', ymd(2004), ['held_military'], ['SGI'], RELEASED, remarks='Two months, accused of being GAM.',
    ad=('arrest', {'type_of_detention': '07000000000029'}, None))

tv = victim('Testifier, Testimony 22 (man, 53)', MALE)
event('T22', 'T22 · Torture of a 53-year-old man, Pidie (2004)', ymd(2004),
      'At his arrest the testifier was beaten, stripped to his underwear and taken by car to a public toilet, where a gun barrel was forced into his mouth, knocking out two teeth, and a shot fired beside his ear left him deaf. At the police station police chief T hit him on the head with a log. He was detained in B Prison until the tsunami.',
      'Pidie', ['torture', 'liberty'], testifier=tv, testifier_rel=SRC_VICTIM, final=ymd(2004, 12, 26))
act('T22', tv, 'torture', ymd(2004), ['beating', 'naked', 'death_threats'], [('POLICE', SUSPECTED)], INJURED_PERM, 'public', 'Public toilet', age='53',
    phys='Two teeth knocked out; hearing lost.')
act('T22', tv, 'torture', ymd(2004), ['beating'], ['POLICE_T', 'POLICE'], loc='police', place='Police station')
act('T22', tv, 'detention', ymd(2004), ['held_regular'], ['POLICE'], RELEASED, place='B Prison',
    final=ymd(2004, 12, 26), remarks='Detained until the tsunami of 26 December 2004.')

# ---------- chains of events ----------
def chain(a, b, kind, remarks=None):
    ins('chain_of_events', dict(chain_of_events_record_number=nid('CE'), event=EVENTS[a], related_event=EVENTS[b], type_of_chain_of_events=kind, remarks=remarks, **common))
for t in ['T3', 'T4', 'T9', 'T34', 'T67']:
    chain('RUMOH', t, '02000000000022', 'Took place at Rumoh Geudong.')
chain('RANCONG', 'T32', '02000000000022', 'The testifier was tortured at the Rancong Post.')

# ---------- intervention: the Commission's urgent reparations ----------
iv = nid('IV')
ins('intervention', dict(intervention_record_number=iv, intervening_party=PERSONS['KKR'], event=EVENTS['RUMOH'], confidentiality='n',
                         date_of_intervention='2023-12-01', parties_requested='Government of Indonesia; Government of Aceh',
                         intervention_status='02000000000045',
                         remarks='Published December 2023 (day not recorded). The Commission issued its Findings Report with recommendations on reparations, legal action against perpetrators and reforms, including urgent reparations for victims.',
                         **common))
multi('intervention', iv, 'type_of_intervention', ['02010000000020', '02030000000020'])

open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'aceh.local.sql'), 'w').write('\n'.join(SQL) + '\n')
counts = {t: sum(1 for s in SQL if s.startswith(f'INSERT INTO {t} ')) for t in ['event', 'act', 'person', 'involvement', 'information', 'arrest', 'torture', 'chain_of_events']}
print(counts, 'statements', len(SQL), 'bytes', sum(len(s) for s in SQL))
