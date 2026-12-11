"""End-to-end test of a fresh install: setup, sign-in, events, acts, persons, sources,
interventions, documents, search and CSV export, CSRF, XSS escaping, confidentiality, roles
and two-step sign-in.

Run against a fresh local database: tests/reset.sh, then python3 tests/e2e.py
"""
import os, re, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
B = os.environ.get("OE_URL", "http://127.0.0.1:8787")
SHOTS = ROOT / "tests" / "shots"
SHOTS.mkdir(exist_ok=True)
# The setup token comes from .dev.vars, the same file `wrangler dev` reads.
TOKEN = re.search(r"^SETUP_TOKEN=(.*)$", (ROOT / ".dev.vars").read_text(), re.M).group(1).strip().strip('"')
from playwright.sync_api import sync_playwright
def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: ok.fails += 1
ok.fails = 0
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    pg = ctx.new_page()
    errors = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "403" not in m.text and "401" not in m.text else None)  # refused logins and edits are deliberate
    pg.goto(B + "/")
    ok("/setup" in pg.url, "fresh install redirects to setup")
    pg.fill("#t", "wrong-token-xxxxxxxx"); pg.fill("#u", "daniele"); pg.fill("#p", "a long enough password")
    pg.click("button.primary")
    ok("wrong" in pg.content(), "setup refuses a wrong token")
    pg.fill("#t", TOKEN); pg.fill("#u", "daniele"); pg.fill("#n", "Daniele D'Esposito"); pg.fill("#p", "a long enough password")
    pg.click("button.primary")
    ok("/login" in pg.url, "setup creates admin then shows login")
    pg.fill("#u", "daniele"); pg.fill("#p", "wrong password here"); pg.click("button.primary")
    ok("Wrong username or password" in pg.content(), "wrong password refused")
    pg.fill("#u", "daniele"); pg.fill("#p", "a long enough password"); pg.click("button.primary")
    ok(pg.url.rstrip('/') == B, "login lands on dashboard")
    pg.screenshot(path=f"{SHOTS}/01-dashboard.png", full_page=True)

    # new event with an XSS attempt in the title
    pg.goto(B + "/events/new")
    pg.fill("#f_event_title", "Raid on <script>alert(1)</script> village")
    pg.fill("#f_initial_date", "2024-03-14")
    pg.fill("#f_event_description", "Security forces entered the village at dawn.")
    pg.select_option("#f_violation_status", index=1)
    geo = pg.locator("#f_geographical_term option").nth(5).get_attribute("value")
    pg.select_option("#f_geographical_term", [geo])
    pg.screenshot(path=f"{SHOTS}/02-new-event.png", full_page=True)
    pg.click("form.form button.primary")
    ok("/events/EV-" in pg.url, "event created")
    ev = pg.url.split("?")[0]
    html = pg.content()
    ok("<script>alert(1)</script>" not in html and "&lt;script&gt;" in html, "title is escaped (no stored XSS)")
    pg.screenshot(path=f"{SHOTS}/03-event.png", full_page=True)

    # act with new victim
    pg.goto(ev + "/acts/new")
    pg.fill("input[name=victim__new]", "Amina K.")
    pg.select_option("#f_type_of_act", index=3)
    pg.fill("#f_initial_date", "2024-03-14")
    pg.click("form.form button.primary")
    ok("/acts/AC-" in pg.url, "act with new victim created")
    act = pg.url.split("?")[0]
    # arrest details
    pg.goto(act + "/details/arrest")
    pg.fill("#f_case_description", "Held without charge for 9 days.")
    pg.click("form.form button.primary")
    ok("Arrest details" in pg.content(), "arrest details saved")
    # torture: only multi fields
    pg.goto(act + "/details/torture")
    pg.click("form.form button.primary")
    ok("Torture details" in pg.content(), "torture details with only multi fields saved")
    # perpetrator
    pg.goto(act + "/involvements/new")
    pg.fill("input[name=perpetrator__new]", "Unit 7, national police")
    pg.select_option("#f_degree_of_involvement", index=1)
    pg.click("form.form button.primary")
    ok("Unit 7" in pg.content(), "perpetrator linked")
    pg.screenshot(path=f"{SHOTS}/04-act.png", full_page=True)
    pg.goto(ev + "/vp")
    ok("Amina K." in pg.content() and "Unit 7" in pg.content(), "victims and perpetrators tab lists both")
    pg.screenshot(path=f"{SHOTS}/05-vp.png", full_page=True)

    # source and intervention
    pg.goto(ev + "/sources/new")
    pg.fill("input[name=source__new]", "Local monitor (anonymous)")
    pg.click("form.form button.primary")
    ok("Local monitor" in pg.content(), "source added")
    pg.goto(ev + "/interventions/new")
    pg.fill("input[name=intervening_party__new]", "Legal aid clinic")
    pg.fill("#f_date_of_intervention", "2024-03-20")
    pg.click("form.form button.primary")
    ok("Legal aid clinic" in pg.content(), "intervention added")

    # second event + chain
    pg.goto(B + "/events/new"); pg.fill("#f_event_title", "Follow-up arrests"); pg.fill("#f_initial_date", "2024-04-02"); pg.click("form.form button.primary")
    ev2 = pg.url.split("?")[0]
    pg.goto(ev + "/chain/new"); pg.select_option("#re", ev2.rsplit("/",1)[1]); pg.click("form.form button.primary")
    ok("Follow-up arrests" in pg.content(), "chain of events link")

    # document upload linked to event
    open("/tmp/testimony.txt","w").write("Testimony of A.K., recorded 15 March 2024.")
    pg.goto(B + "/documents/new?entity=event&record=" + ev.rsplit("/",1)[1])
    pg.set_input_files("#file", "/tmp/testimony.txt")
    pg.fill("#f_title", "Testimony A.K.")
    pg.click("form.form button.primary")
    ok("Testimony A.K." in pg.content(), "document uploaded and linked")
    doc_href = pg.locator("ul.docs a").first.get_attribute("href")
    with pg.expect_download() as d:
        pg.goto(B + doc_href); pg.click("text=Download")
    path = d.value.path()
    ok(open(path).read().startswith("Testimony of A.K."), "document downloads intact")

    # analysis
    pg.goto(B + "/analysis")
    ok("Acts by type" in pg.content(), "analysis page renders")
    pg.screenshot(path=f"{SHOTS}/06-analysis.png", full_page=True)
    pg.goto(B + "/analysis/search?run=1&type=event&text=Raid")
    ok("1 result" in pg.content(), "search finds the event")
    with pg.expect_download() as d:
        pg.click("text=Download CSV")
    ok("Raid on" in open(d.value.path(), encoding="utf-8-sig").read(), "CSV export works")

    # CSRF: post without token, and from another origin
    st = pg.evaluate("u => fetch(u, {method:'POST', body:new URLSearchParams({x:'1'}), redirect:'manual'}).then(r => r.status)", ev + "/delete")
    ok(st == 403, "signed-in POST without CSRF token refused (%d)" % st)
    st = pg.evaluate("u => fetch(u, {method:'POST', body:new URLSearchParams({_csrf:'guess'}), redirect:'manual'}).then(r => r.status)", ev + "/delete")
    ok(st == 403, "signed-in POST with a wrong CSRF token refused (%d)" % st)
    r = pg.request.post(ev + "/delete", form={"x": "1"}, headers={"Origin": "https://evil.example"})
    ok(r.status == 403, "POST from another site refused (%d)" % r.status)

    # make event 2 confidential; create a viewer; viewer must not see it
    pg.goto(ev2 + "/edit"); pg.check("#f_confidentiality"); pg.click("form.form button.primary")
    pg.goto(B + "/admin/users/new"); pg.fill("#u", "reader"); pg.check("input[value=viewer]"); pg.click("button.primary")
    temp = pg.locator("code.key").inner_text()
    pg.screenshot(path=f"{SHOTS}/07-admin.png", full_page=True)

    v = b.new_context(viewport={"width": 390, "height": 844}).new_page()
    v.goto(B + "/login"); v.fill("#u", "reader"); v.fill("#p", temp); v.click("button.primary")
    ok("/account/password" in v.url, "new user must change password")
    v.fill("#cur", temp); v.fill("#new", "reader password long"); v.click("button.primary")
    v.goto(B + "/events")
    ok("Raid on" in v.content() and "Follow-up arrests" not in v.content(), "viewer cannot see confidential event in list")
    rr = v.goto(ev2)
    ok(rr.status == 404, "viewer gets 404 on confidential event")
    rr = v.goto(ev + "/edit")
    ok(rr.status == 403, "viewer cannot edit")
    v.goto(B + "/"); v.screenshot(path=f"{SHOTS}/08-mobile-dashboard.png", full_page=True)
    v.goto(ev + "/vp"); v.screenshot(path=f"{SHOTS}/09-mobile-vp.png", full_page=True)
    v.click(".burger"); v.screenshot(path=f"{SHOTS}/10-mobile-menu.png")

    # unauthenticated document download
    anon = b.new_context().new_page()
    rr = anon.goto(B + doc_href + "/download")
    ok("/login" in anon.url, "anonymous download refused")

    # 2FA
    pg.goto(B + "/account/2fa")
    secret = pg.locator("input[name=secret]").get_attribute("value")
    import hmac, hashlib, struct, base64
    def totp(s):
        k = base64.b32decode(s); c = struct.pack(">Q", int(time.time()) // 30)
        h = hmac.new(k, c, hashlib.sha1).digest(); o = h[-1] & 15
        return "%06d" % ((struct.unpack(">I", h[o:o+4])[0] & 0x7fffffff) % 1000000)
    pg.fill("#code", totp(secret)); pg.click("button.primary")
    ok("Two-step sign-in is now on" in pg.content(), "2FA turned on")
    t = b.new_context().new_page()
    t.goto(B + "/login"); t.fill("#u", "daniele"); t.fill("#p", "a long enough password"); t.click("button.primary")
    ok("/login/2fa" in t.url, "login asks for 2FA code")
    t.goto(B + "/events"); ok("/login/2fa" in t.url, "half-signed-in session cannot open records")
    t.fill("#code", "000000"); t.click("button.primary"); ok("did not work" in t.content(), "wrong 2FA code refused")
    t.fill("#code", totp(secret)); t.click("button.primary"); ok(t.url.rstrip('/') == B, "right 2FA code signs in")

    # delete event cascades
    pg.goto(ev + "/delete"); pg.click("button.danger")
    ok("Deleted" in pg.content(), "event deleted")
    pg.goto(B + "/persons"); ok("Amina K." in pg.content(), "persons stay after event delete")

    ok(not errors, "no console errors: %s" % errors[:3])
    print("FAILS:", ok.fails)
    b.close()
sys.exit(1 if ok.fails else 0)
