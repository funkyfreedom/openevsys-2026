"""Checks the shared demo account: it can read everything and change nothing, not even its
own password.

Run against a fresh local database: tests/reset.sh, then python3 tests/demo_test.py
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
    b=p.chromium.launch(); pg=b.new_context().new_page()
    pg.goto(B+"/"); pg.fill("#t",TOKEN); pg.fill("#u","daniel"); pg.fill("#n","D"); pg.fill("#p","a long enough password"); pg.click("button.primary")
    pg.fill("#u","daniel"); pg.fill("#p","a long enough password"); pg.click("button.primary")
    pg.goto(B+"/admin/users/new"); pg.fill("#u","demo"); pg.check("input[value=viewer]"); pg.click("button.primary")
    temp=pg.locator("code.key").inner_text()
    v=b.new_context().new_page()
    v.goto(B+"/login"); v.fill("#u","demo"); v.fill("#p",temp); v.click("button.primary")
    # first login asks to change the password; the demo account must refuse even that
    ok("/account/password" in v.url, "new account is sent to change password")
    v.fill("#cur",temp); v.fill("#new","another long password"); v.click("button.primary")
    ok("shared demo account" in v.content(), "demo cannot change its password")
    subprocess.run(["npx","wrangler","d1","execute","openevsys","--local","-y","--command","UPDATE users SET must_change_pw=0 WHERE username='demo'"],cwd=ROOT,capture_output=True)
    v.goto(B+"/findings")
    ok("shared demo account" in v.content() and "cannot change anything" in v.content(), "demo banner shows")
    r=v.goto(B+"/events/new"); ok(r.status==403 or "Not allowed" in v.content(), "demo cannot add events")
    b.close()
sys.exit(1 if ok.fails else 0)
