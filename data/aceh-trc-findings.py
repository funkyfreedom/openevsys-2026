"""The 8 findings and 4 periods of the Aceh Truth and Reconciliation Commission, for the Findings page.

    python3 data/aceh-trc-findings.py

Writes data/findings.local.sql. Load it after the test data (aceh-trc-test-data.py), with
    npx wrangler d1 execute openevsys --local --file data/findings.local.sql
Every finding quotes the Commission's conclusion and names the chapter it comes from.
"""
import os

SRC = "Peulara Damèe: Nurturing Peace, summary of the Findings Report of the Aceh Truth and Reconciliation Commission (Asia Justice and Rights with KontraS Aceh, LBH Aceh and PASKA, 2024)"
F = [
 (1, "Who was responsible for the violations?",
  "The Commission found that Indonesian security forces were responsible for the overwhelming majority of the violations reported to it. It concluded that they committed systematic violations against civilians on a mass scale, meeting the threshold of crimes against humanity and war crimes.\n\nIt also found violations by members of the Free Aceh Movement (GAM), but judged them to be isolated incidents, not the policy of GAM's leadership.",
  SRC + ", chapter Conclusions and accountability",
  "Of 10,652 reported acts of violence, the Commission attributed 98% to Indonesian security forces and 2% to GAM members.",
  "perp_act"),
 (2, "Which violations were most common, and how were they linked?",
  "The Commission focused on torture, sexual violence, extrajudicial killing and enforced disappearance, the violations most consistently committed by the security forces.\n\nIt found that arbitrary arrest and detention came first in almost every incident and opened the way to the others, and that many victims suffered several violations in the same or linked episodes.",
  SRC + ", chapter Findings and analysis",
  "From 4,765 processed statements, the Commission identified 10,652 acts of violence.",
  "acts,chains"),
 (3, "Who were the victims?",
  "The Commission concluded that victims were not chosen at random: they were targeted by the parties to the conflict, mostly civilians suspected of links with GAM, and their relatives. Most victims were men. Women were victims of torture, arbitrary detention and sexual violence, and men were also victims of sexual violence.",
  SRC + ", chapter Findings and analysis, section Victims",
  "At least 8,029 victims: 7,181 men and 848 women. Torture: 3,021 men and 327 women. Sexual violence: 165 acts, 78 against women and 87 against men. Arbitrary arrest and detention: 1,776 men and 144 women.",
  "victim_sex_act"),
 (4, "When did the violence happen?",
  "The Commission divided the conflict into four periods and found the most reported violations in the last three: the Military Operations Area (DOM) period, Operation Sandi, and the Martial Law and Civil Emergency periods.",
  SRC + ", chapters Background and Findings and analysis",
  "Acts of violence by period: DOM 1,792; Operation Sandi 4,364; Martial Law and Civil Emergency 4,496.",
  "timeline"),
 (5, "Where did it happen?",
  "The Commission found special sites of torture: military posts, unit headquarters, and civilian or public buildings turned into tactical posts. It singled out the Rumoh Geudong in Pidie, a Kopassus post and torture centre from 1990 to 1998, and the Rancong post in Lhokseumawe, inside the compound of the gas company PT Arun.",
  SRC + ", chapter Findings and analysis, section Prominent sites of violence",
  "Places of arbitrary arrest and detention: military posts 966, places linked to victims 849, victims' homes 498, administrative locations 472, police posts 277.",
  "area,chains"),
 (6, "How, and why?",
  "The Commission found that torture was used to locate GAM members, break up the underground network, recruit spies, and punish those who gave GAM food or shelter. It concluded that the interrelated violence showed an aim to destroy human dignity as part of a strategy to crush the resistance.",
  SRC + ", chapter Findings and analysis, section Patterns of and motives for violence",
  "",
  "methods"),
 (7, "What became of the victims?",
  "The Commission recorded unlawful killings and enforced disappearances on a large scale, and found that those responsible acted with almost total impunity.",
  SRC + ", chapters Findings and analysis and Conclusions and accountability",
  "Extrajudicial killing: 1,085 men and 38 women. Enforced disappearance: 359 men and 10 women.",
  "outcome"),
 (8, "What does this rest on, and what is missing?",
  "The Commission based its findings on statements from victims and their families, documents from government and non-government bodies, in-depth investigations, and analysis across all sources. It heard more than 5,000 victims.\n\nThis database holds a small selection of cases from the published summary. It shows the patterns in those cases and cannot confirm the Commission's totals.",
  SRC + ", chapter Findings and analysis, section The basis of the findings",
  "4,765 statements processed.",
  "sources,gaps"),
]
P = [
 ("Militarised violence", "1976-12-04", "1989-01-01", "First period named by the Commission"),
 ("DOM period", "1989-01-01", "1998-08-01", "Commission: 1,792 acts. Start and end approximate to the month"),
 ("Operation Sandi", "1998-08-01", "2003-05-19", "Commission: 4,364 acts"),
 ("Martial Law and Civil Emergency", "2003-05-19", "2005-06-01", "Commission: 4,496 acts. End approximate to the month"),
]
q = lambda s: "'" + s.replace("'", "''") + "'"
out = ["DELETE FROM findings;", "DELETE FROM periods;"]
for f in F:
    out.append("INSERT INTO findings (position, question, finding, source, reference, charts, updated_by) VALUES (%d,%s,%s,%s,%s,%s,'daniel');" % (f[0], q(f[1]), q(f[2]).replace("\n", "'||char(10)||'"), q(f[3]), q(f[4]), q(f[5])))
for p in P:
    out.append("INSERT INTO periods (label, start_date, end_date, note) VALUES (%s,%s,%s,%s);" % tuple(map(q, p)))
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "findings.local.sql"), "w").write("\n".join(out) + "\n")
print(len(out))
