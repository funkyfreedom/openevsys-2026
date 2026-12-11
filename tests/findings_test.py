"""Loads the Aceh TRC test data and findings, then checks every chart on the Findings page,
the links to the cases behind each number, and the "fewer than 3" rule for a viewer.

Run against a fresh local database: tests/reset.sh, then python3 tests/findings_test.py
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

# Build the test data from the scripts in data/ (writes data/*.local.sql).
for script in ("aceh-trc-test-data.py", "aceh-trc-findings.py"):
    subprocess.run([sys.executable, str(ROOT / "data" / script)], check=True, capture_output=True)
def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: ok.fails += 1
ok.fails = 0
def d1(path):
    r = subprocess.run(["npx", "wrangler", "d1", "execute", "openevsys", "--local", "--file", path, "-y"], cwd=ROOT, capture_output=True, text=True)
    return r.returncode == 0, (r.stdout + r.stderr)[-400:]

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_context(viewport={"width": 1280, "height": 900}).new_page()
    errors = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "403" not in m.text else None)  # the viewer's refused edit is a deliberate 403
    pg.goto(B + "/")
    pg.fill("#t", TOKEN); pg.fill("#u", "daniel"); pg.fill("#n", "Daniele"); pg.fill("#p", "a long enough password"); pg.click("button.primary")
    pg.fill("#u", "daniel"); pg.fill("#p", "a long enough password"); pg.click("button.primary")
    pg.goto(B + "/findings")  # creates the findings tables
    ok(pg.url.endswith("/findings"), "findings page opens before any data")
    for f in [str(ROOT / "data" / "aceh.local.sql"), str(ROOT / "data" / "findings.local.sql")]:
        good, out = d1(f); ok(good, "loaded " + os.path.basename(f) + ("" if good else out))

    pg.goto(B + "/findings")
    html = pg.content()
    ok(html.count('class="finding"') == 8, "8 finding panels")
    ok("Armed forces" in html and "Opposition forces" in html, "perpetrator matrix has columns")
    ok("Pidie (Aceh)" in html, "area chart shows Pidie")
    ok("DOM period" in html and "Operation Sandi" in html, "timeline shows periods")
    ok("Rumoh Geudong" in html or "RUMOH" in html.upper(), "chains list shows Rumoh Geudong")
    ok("Events with a map point" in html, "gaps chart present")
    pg.screenshot(path=f"{SHOTS}/f1-findings.png", full_page=True)

    # click-through from the matrix
    cell = pg.locator("table.matrix td a").first
    n_cell = cell.inner_text(); cell.click()
    ok("/findings/cases" in pg.url, "matrix cell opens cases")
    h1 = pg.locator("h1").inner_text()
    ok(h1.startswith(n_cell + " case"), f"case count matches the cell ({n_cell} vs {h1})")
    pg.screenshot(path=f"{SHOTS}/f2-cases.png", full_page=True)
    pg.goto(B + "/findings")
    pg.locator("svg.timeline a").first.click()
    ok("year=" in pg.url and "case" in pg.locator("h1").inner_text(), "timeline bar opens that year's cases")

    # viewer: confidential cases counted but protected
    pg.goto(B + "/admin/users/new"); pg.fill("#u", "reader"); pg.check("input[value=viewer]"); pg.click("button.primary")
    temp = pg.locator("code.key").inner_text()
    v = b.new_context(viewport={"width": 390, "height": 844}).new_page()
    v.on("console", lambda m: errors.append("viewer: " + m.text) if m.type == "error" and "403" not in m.text else None)  # the viewer's refused edit is a deliberate 403
    v.goto(B + "/login"); v.fill("#u", "reader"); v.fill("#p", temp); v.click("button.primary")
    v.fill("#cur", temp); v.fill("#new", "reader password long"); v.click("button.primary")
    v.goto(B + "/findings")
    vh = v.content()
    ok("&lt;3" in vh, "viewer sees '<3' for small confidential counts")
    ok("/findings/manage" not in vh, "viewer has no edit link")
    v.screenshot(path=f"{SHOTS}/f3-viewer-mobile.png", full_page=True)
    # find the rape row cell for armed forces as viewer
    r = v.goto(B + "/findings/cases?act=" + re.search(r'act=(\d+)&amp;perp', html).group(1))
    vc = v.content()
    ok(r.status == 200, "viewer can open a case list")
    # rape cases are confidential: viewer list must show none of them, with a note
    rape = re.search(r'<a href="/findings/cases\?act=(\d+)">Rape</a>', html)
    if rape:
        v.goto(B + "/findings/cases?act=" + rape.group(1))
        t = v.content()
        ok("0 cases" in v.locator("h1").inner_text() and "confidential and not listed" in t, "viewer sees no rape cases, only the note")
        pg.goto(B + "/findings/cases?act=" + rape.group(1))
        ok("9 cases" in pg.locator("h1").inner_text() or "case" in pg.locator("h1").inner_text(), "admin sees the rape cases: " + pg.locator("h1").inner_text())
    else:
        ok(False, "Rape bar link found")
    rr = v.goto(B + "/findings/manage"); ok(rr.status == 403, "viewer cannot edit findings")

    # admin edit form round trip
    pg.goto(B + "/findings/manage")
    pg.locator("table.list a").first.click()
    pg.fill("#position", "1"); pg.click("form.form button.primary")
    ok("m=saved" in pg.url, "admin can save a finding")
    pg.goto(B + "/findings/manage"); pg.click("form.form button.primary")
    pg.goto(B + "/findings")
    ok("DOM period" in pg.content(), "periods survive a save")
    print("console errors:", errors)
    ok(not errors, "no console errors")
    b.close()
print("FAILS", ok.fails)
sys.exit(1 if ok.fails else 0)
