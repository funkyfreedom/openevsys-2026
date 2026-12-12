"""Builds the OpenEvsys 2026 mini site into public/. Run: python3 build.py"""
import json, pathlib, html

D = "https://openevsys2026.thepowerofdocumentation.org"
APP = "https://openevsys-2026.nonprofitbuilder-org.workers.dev"
POD = "https://thepowerofdocumentation.org"
REPO = "https://github.com/funkyfreedom/openevsys-2026"
GUIDE = "https://asia-ajar.org/resources/books-research/peulara-damee-a-plain-guide/"
FULL = "https://kkr.acehprov.go.id/media/2025.07/peulara_damee_nurturing_peace_---_eng_-_digital_e-book_11.pdf"
USER, PW = "demo", "openevsys-demo-2026"
OUT = pathlib.Path(__file__).parent / "public"

NAV = [("/#demo", "Try the demo"), ("/#aceh", "Aceh cases"), ("/#findings", "Findings"),
       ("/security/", "What we found"), ("/rebuild/", "The rebuild"), ("/why-cloudflare/", "Why Cloudflare")]


def page(path, title, desc, body, ld):
    url = D + path
    nav = "".join(f'<a href="{h}"{" aria-current=\"page\"" if h == path else ""}>{l}</a>' for h, l in NAV)
    t = html.escape(title, quote=True); d = html.escape(desc, quote=True)
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{t}</title>
<meta name="description" content="{d}">
<link rel="canonical" href="{url}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:site_name" content="OpenEvsys 2026">
<meta property="og:locale" content="en_GB">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{t}">
<meta property="og:description" content="{d}">
<meta property="og:image" content="{D}/og.jpg?v=2">
<meta property="og:image:secure_url" content="{D}/og.jpg?v=2">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="OpenEvsys 2026: the human rights violations database, rebuilt safe. Demo with cases from the Aceh Truth and Reconciliation Commission.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{t}">
<meta name="twitter:description" content="{d}">
<meta name="twitter:image" content="{D}/og.jpg?v=2">
<meta name="twitter:image:alt" content="OpenEvsys 2026, rebuilt safe">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#1d2433">
<link rel="stylesheet" href="/site.css?v=2">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="wrap bar">
    <a class="brand" href="/"><img src="/favicon.svg" width="30" height="30" alt=""><span>OpenEvsys <b>2026</b></span></a>
    <button class="menu-btn" type="button" aria-expanded="false" aria-controls="nav"><span class="bars" aria-hidden="true"></span><span class="vh">Menu</span></button>
    <nav id="nav" aria-label="Main">{nav}</nav>
  </div>
</header>
<main id="main">
{body}
</main>
<footer class="foot">
  <div class="wrap">
    <p>OpenEvsys 2026 was produced by Daniel D'Esposito as part of <a href="{POD}/">The Power of Documentation</a>, made with Claude. OpenEvsys was first released by HURIDOCS in 2009 under the AGPL, and the rebuild keeps that licence. Code: <a href="{REPO}">github.com/funkyfreedom/openevsys-2026</a>.</p>
    <p>The elephant is the original OpenEvsys logo, drawn by Respere Lanka in Colombo, the team that built the first OpenEvsys with HURIDOCS. The elephant is a symbol of Sri Lanka. <a href="/rebuild/#credits">Credits</a>.</p>
    <p>The test cases come from the findings of the Aceh Truth and Reconciliation Commission, as summarised in <a href="{GUIDE}">Peulara Damèe: A Plain Guide</a>. The report and its testimonies belong to the Commission and the people who gave them.</p>
    <p><strong>Accessibility.</strong> We built this site to work with a keyboard, screen readers, phone screens and 200% zoom, with high-contrast text, and we aim for WCAG 2.2 AA. If anything gets in your way, <a href="{POD}/#contact">tell us</a> and we'll fix it.</p>
  </div>
</footer>
<div class="sticky" role="region" aria-label="Try the demo">
  <div class="wrap">
    <p>Try OpenEvsys 2026 with the shared demo account.</p>
    <div class="links"><a class="btn" href="{APP}/login">Open the demo</a><a class="btn ghost" href="/#demo">Sign-in details</a></div>
  </div>
</div>
<script src="/site.js?v=1" defer></script>
</body>
</html>
"""


def crumbs(path, name):
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "OpenEvsys 2026", "item": D + "/"},
        {"@type": "ListItem", "position": 2, "name": name, "item": D + path}]}


def site_ld():
    return {"@type": "WebSite", "@id": D + "/#site", "url": D + "/", "name": "OpenEvsys 2026", "inLanguage": "en",
            "publisher": {"@type": "Person", "name": "Daniel D'Esposito", "sameAs": ["https://www.linkedin.com/in/ddesposito", "https://x.com/danieldesposito"]},
            "isPartOf": {"@type": "WebSite", "name": "The Power of Documentation", "url": POD + "/"}}


# ---------------- home ----------------
home = f"""
<section class="hero">
  <div class="wrap">
    <p class="kicker">The Power of Documentation</p>
    <h1>OpenEvsys, rebuilt safe for 2026.</h1>
    <p class="lede">OpenEvsys was a database for documenting human rights violations, first released by HURIDOCS in 2009 and retired in 2020. We read through the original code, found serious security holes, and rebuilt it from scratch.</p>
    <p class="lede">Same Events methodology. Same thesauri. A modern, careful foundation underneath.</p>
    <div class="demo" id="demo">
      <h2>Try the demo</h2>
      <p>Sign in with the shared account. It can read every case that isn't confidential, and it can't change anything.</p>
      <dl class="creds">
        <dt>Address</dt><dd><a href="{APP}/login">openevsys-2026.nonprofitbuilder-org.workers.dev</a></dd>
        <dt>Username</dt><dd><code>{USER}</code> <button class="copy" type="button" data-copy="{USER}" hidden>Copy</button></dd>
        <dt>Password</dt><dd><code>{PW}</code> <button class="copy" type="button" data-copy="{PW}" hidden>Copy</button></dd>
      </dl>
      <p class="muted">This is a public demo, so please don't enter real cases. Anyone reading this page can see what's in it.</p>
      <div class="cta"><a class="btn" href="{APP}/login">Open the demo</a><a class="btn ghost" href="#findings">See the Findings page first</a></div>
    </div>
  </div>
</section>

<section id="aceh">
  <div class="wrap">
    <h2>Real cases from a truth commission</h2>
    <div class="narrow">
      <p>Sample records don't test much. So we entered cases from a real report: <em>Peulara Damèe: Nurturing Peace</em>, the Findings Report of the Aceh Truth and Reconciliation Commission. The Commission collected 5,195 testimonies about violations committed in Aceh between 1976 and 2005.</p>
      <p>We worked from the English summary, <a href="{GUIDE}">Peulara Damèe: A Plain Guide</a>, published by Asia Justice and Rights (AJAR) with KontraS Aceh, LBH Aceh and PASKA. The Commission's <a href="{FULL}">full English report</a> came out in August 2025.</p>
    </div>
    <div class="grid grid3">
      <div class="card"><p class="num">40</p><p>events, from single arrests to Rumoh Geudong, the Kopassus post in Pidie used for torture from 1990 to 1998</p></div>
      <div class="card"><p class="num">85</p><p>acts: torture, rape, disappearance, killing, arrest, destruction of property, each linked to its victim</p></div>
      <div class="card"><p class="num">110</p><p>people: victims, perpetrator units and the sources who reported each case, with 77 source records</p></div>
    </div>
    <div class="narrow">
      <h3>How the cases are recorded</h3>
      <p>Each case follows the Events methodology: who did what to whom, when, where, and who reported it. Small incidents are linked to the larger operations they belong to, the way the Commission linked them.</p>
      <p>Dates are kept the way the report gives them, so "1990" stays a year and "May 2003" stays a month. We didn't invent a day the report doesn't state.</p>
      <p><strong>The 13 cases of sexual violence are marked confidential.</strong> The demo account counts them in the charts but can't open them, and their descriptions are kept short.</p>
      <p class="muted">This is a test set: a selection of the cases the summary describes in detail. For the full picture, read the Commission's report.</p>
    </div>
  </div>
</section>

<section id="findings">
  <div class="wrap">
    <h2>Findings, next to the evidence</h2>
    <div class="narrow">
      <p>A truth commission's report ends with conclusions. Who was responsible. Who the victims were. When and where it happened. So we added a Findings page that puts each conclusion beside fixed charts built from the cases in the database.</p>
      <p>There is no search to run. You read the finding, you see the pattern, and you click any number to open the cases behind it.</p>
    </div>
    <figure>
      <img src="/img/findings-who.webp" width="1080" height="770" alt="The Findings page: the question 'Who was responsible for the violations?', the Commission's finding, its own figure of 98% of acts attributed to Indonesian security forces, and a chart of the cases in the database.">
      <figcaption>Each panel: the finding, the Commission's own figures, then what the cases in this database show.</figcaption>
    </figure>
    <div class="grid">
      <figure>
        <img src="/img/findings-matrix.webp" width="1080" height="960" loading="lazy" alt="A table of type of act against type of perpetrator. The armed forces column holds most acts: 15 torture, 9 rape, 8 disappearance.">
        <figcaption>Who did what: every number opens the cases behind it.</figcaption>
      </figure>
      <figure>
        <img src="/img/findings-timeline.webp" width="1080" height="400" loading="lazy" alt="A bar chart of acts per year from 1976 to 2004, with the Commission's conflict periods shaded behind: DOM period, Operation Sandi, Martial Law.">
        <figcaption>When: acts per year, with the Commission's periods of the conflict behind them.</figcaption>
      </figure>
    </div>
    <div class="narrow">
      <h3>The 8 questions on the page</h3>
      <ol>
        <li>Who was responsible for the violations?</li>
        <li>Which violations were most common, and how were they linked?</li>
        <li>Who were the victims?</li>
        <li>When did the violence happen?</li>
        <li>Where did it happen?</li>
        <li>How, and why?</li>
        <li>What became of the victims?</li>
        <li>What does this rest on, and what is missing?</li>
      </ol>
      <div class="note"><p>The charts count what was documented in this database. That shows patterns in the recorded cases, and it can't confirm the Commission's totals. Every panel says so, and the last one shows which fields are still missing (for example, the victim's age is known for only 7 of 85 acts).</p></div>
      <p>An administrator writes the findings and sets the periods, so the same page works for any report. The charts and the rules that protect confidential cases are built in.</p>
    </div>
  </div>
</section>

<section>
  <div class="wrap">
    <h2>What we did</h2>
    <div class="grid grid3">
      <div class="card"><h3><a href="/security/">What we found in the original</a></h3><p>Files anyone could upload and download, database queries open to injection, weak password storage. And what replaced each one.</p><a class="more" href="/security/">Read the review</a></div>
      <div class="card"><h3><a href="/rebuild/">The rebuild</a></h3><p>What stayed (the methodology, 4,524 thesaurus terms in 3 languages) and what's new, from two-step sign-in to an audit log.</p><a class="more" href="/rebuild/">See what changed</a></div>
      <div class="card"><h3><a href="/why-cloudflare/">Why Cloudflare</a></h3><p>No server to patch, data kept in Europe, backups you can rewind. And an honest word on the limits.</p><a class="more" href="/why-cloudflare/">Read why</a></div>
    </div>
  </div>
</section>

<section>
  <div class="wrap narrow">
    <h2>Still running the original?</h2>
    <p>Some organisations may still have an old OpenEvsys installation. If you do, take it off the public internet, or put it behind a VPN, until you can move your data.</p>
    <p>The rebuild comes with an importer that reads a database dump from an old installation and brings the records across, with documents marked confidential until someone reviews them. <a href="{POD}/#contact">Get in touch</a> if you'd like help.</p>
  </div>
</section>
"""

home_ld = {"@context": "https://schema.org", "@graph": [site_ld(), {
    "@type": "SoftwareApplication", "name": "OpenEvsys 2026", "applicationCategory": "BusinessApplication",
    "operatingSystem": "Web", "url": D + "/", "license": "https://www.gnu.org/licenses/agpl-3.0.html",
    "codeRepository": REPO, "description": "A safe rebuild of OpenEvsys, the Events-methodology database for documenting human rights violations, with a demo holding cases from the Aceh Truth and Reconciliation Commission.",
    "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}}]}

# ---------------- security ----------------
rows = [
    ("Files could be uploaded and read without signing in",
     "A component that came bundled with the system accepted uploads and handed out files to anyone who asked, signed in or not.", "Critical",
     "Every request is checked against a signed-in session. Documents sit in private storage and only download for people allowed to see the record they belong to."),
    ("Database queries open to injection",
     "Some pages built database queries by pasting in text straight from the web address or a form. A crafted request could read or change records.", "High",
     "Every value from a user goes to the database as a separate parameter. Table and column names come only from the data model, and the code checks them."),
    ("Scripts hidden in saved text",
     "Text saved in a record could carry a script that ran in the next reader's browser, with their access.", "High",
     "Everything is escaped when it's shown, and a strict content security policy blocks any script the site didn't ship itself."),
    ("No protection against forged requests",
     "Another website could make a signed-in user's browser submit changes without them knowing.", "High",
     "Every form carries a secret token, and the server also checks that the request came from the site itself."),
    ("Weak password storage",
     "Passwords were stored with old, fast hashes (MD5 and SHA-1). If the database ever leaked, most passwords could be cracked in hours.", "High",
     "Passwords are stored with PBKDF2 (100,000 rounds, a unique salt each). Two-step sign-in with an authenticator app, and limits on wrong attempts."),
    ("An abandoned platform",
     "It only runs on PHP 5, which stopped getting security updates at the end of 2018.", "High",
     "There's no server of our own to patch. The app runs on Cloudflare Workers, which Cloudflare keeps up to date."),
]
trs = "".join(f'<tr><th scope="row">{a}</th><td>{b}</td><td><span class="tag high">{c}</span></td><td><span class="tag fixed">Fixed</span> {d}</td></tr>' for a, b, c, d in rows)
security = f"""
<section class="hero">
  <div class="wrap">
    <p class="kicker">Security review</p>
    <h1>What we found in the original OpenEvsys</h1>
    <p class="lede">Before rebuilding, we read through the last version of the original code that HURIDOCS published on GitHub. It was written for PHP 5 between 2008 and 2013, and some of what we found was serious.</p>
  </div>
</section>
<section>
  <div class="wrap">
    <div class="warn narrow"><p><strong>We describe the problems at a general level only.</strong> Some organisations may still run the original, so we've left out the file names and steps that would help someone attack them.</p></div>
    <h2>The problems, and what replaced them</h2>
    <div class="tablewrap"><table>
      <thead><tr><th scope="col">Problem</th><th scope="col">What it meant</th><th scope="col">Severity</th><th scope="col">In OpenEvsys 2026</th></tr></thead>
      <tbody>{trs}</tbody>
    </table></div>
    <p class="muted">Severity is our own rating, based on what an attacker could do without an account.</p>
  </div>
</section>
<section>
  <div class="wrap narrow">
    <h2>Checking the new code</h2>
    <h3>An automated scan</h3>
    <p>On 11 December 2026 we ran the new code through Aikido, an automated security scanner. It flagged 3 issues.</p>
    <p>We fixed 1: a helper that sends people back to a page after saving now only accepts addresses on the site itself. We reviewed the other 2 and recorded why they can't be exploited. One is in an offline script that builds the test data and never runs in the app. The other is in the database helpers, which only accept table and column names from the data model. Aikido scans again every time the code changes.</p>
    <h3>Automated tests</h3>
    <p>61 automated browser tests run against the app: sign-in and two-step sign-in, wrong passwords, roles and permissions, confidential records, forged requests, exports, and the Findings page's rules for confidential cases.</p>
    <h3>What hasn't been done</h3>
    <p>No independent security firm has reviewed the rebuild. If you plan to use it for real cases, have it reviewed first, and switch on the extra sign-in gate described on the <a href="/why-cloudflare/">Cloudflare page</a>.</p>
  </div>
</section>
"""
sec_ld = {"@context": "https://schema.org", "@graph": [site_ld(), {"@type": "WebPage", "name": "What we found in the original OpenEvsys", "url": D + "/security/"}, crumbs("/security/", "What we found")]}

# ---------------- rebuild ----------------
rebuild = f"""
<section class="hero">
  <div class="wrap">
    <p class="kicker">The rebuild</p>
    <h1>A complete rebuild, same methodology</h1>
    <p class="lede">We kept what made OpenEvsys useful to documentation teams and rewrote everything underneath it.</p>
  </div>
</section>
<section>
  <div class="wrap">
    <h2>What stayed</h2>
    <div class="grid">
      <div class="card"><h3>The Events methodology</h3><p>Who did what to whom. Events, acts, involvements, people, sources, interventions and chains of events, with the details for arrest, killing, torture and destruction. The fields come from the original data dictionary.</p></div>
      <div class="card"><h3>The HURIDOCS thesauri</h3><p>All 4,524 terms of the micro-thesauri, in English, French and Spanish, with their hierarchy. Search can include the narrower terms under any term.</p></div>
      <div class="card"><h3>Confidential records</h3><p>Any record can be marked confidential. Only administrators, the person who entered it and people given access can see it.</p></div>
      <div class="card"><h3>Roles</h3><p>Administrators, editors who enter and change records, and viewers who can only read.</p></div>
    </div>
  </div>
</section>
<section>
  <div class="wrap">
    <h2>What's new</h2>
    <div class="grid">
      <div class="card"><h3>Safer sign-in</h3><p>Strong password storage, two-step sign-in with an authenticator app, sessions that expire, and limits on wrong attempts. New users must change the password they were given.</p></div>
      <div class="card"><h3>An audit log</h3><p>Who signed in, who changed which record, who exported what. Administrators can filter it by person and action.</p></div>
      <div class="card"><h3>Private document storage in Europe</h3><p>Uploaded documents sit in private storage in the EU and are always sent as downloads, never opened inside the site.</p></div>
      <div class="card"><h3>The Findings page</h3><p>Conclusions of a report next to fixed charts of the cases: who did what to whom, when, where, how, what became of the victims, and what's missing. <a href="/#findings">See it</a>.</p></div>
      <div class="card"><h3>Analysis and export</h3><p>Counts by type, year, place and perpetrator, search across records with thesaurus terms, and CSV export that spreadsheets can't turn into formulas.</p></div>
      <div class="card"><h3>Works on a phone</h3><p>A menu button and a bottom bar on small screens, forms sized for thumbs, and dates shown the way the source gives them.</p></div>
    </div>
  </div>
</section>
<section>
  <div class="wrap narrow">
    <h2>Bringing old data across</h2>
    <p>An importer reads a database dump from an old OpenEvsys installation and turns it into data for the new one, with a report of what came across. Imported documents are marked confidential until someone reviews them.</p>
    <h2>How it's built</h2>
    <p>The original ran on PHP and MySQL on a server you looked after yourself. The rebuild uses current tools, with nothing to install or patch on a server.</p>
    <ul class="built">
      <li><strong>TypeScript</strong> in place of PHP. It's JavaScript with types: the code says what shape each piece of data has (a person, an event, a date), and mistakes are caught before the code runs.</li>
      <li><strong>Hono</strong>, a small web framework that sends each request to the right piece of code.</li>
      <li><strong>Pages built on the server</strong>, written in JSX. The browser gets finished pages and one small script, so it loads fast on a weak connection. Everything printed on a page is escaped, so text typed into a record can't run as code.</li>
      <li><strong>Cloudflare Workers</strong> to run it: no server to maintain, and it starts in milliseconds close to whoever opens it.</li>
      <li><strong>Cloudflare D1</strong> in place of MySQL: a SQLite database, run and backed up by Cloudflare, kept in the EU. The database creates itself and loads the thesauri the first time the app starts.</li>
      <li><strong>Cloudflare R2</strong> for uploaded documents: private storage in the EU, never reachable at a public address.</li>
      <li><strong>Standard security building blocks</strong>: passwords stored with PBKDF2, two-step sign-in with the codes any authenticator app gives (TOTP), and no outside sign-in service.</li>
      <li><strong>GitHub</strong> for the code. Every change is built and published by Cloudflare automatically.</li>
      <li><strong>Checks on every change</strong>: Playwright drives a real browser through 61 tests, Prettier keeps the code tidy, and Aikido scans for security problems.</li>
    </ul>
    <p>The one trade-off: it's tied to Cloudflare. Moving it elsewhere means swapping the database and file storage for other equivalents. The rest of the code stays as it is.</p>
    <p>The code is open under the AGPL, like the original: <a href="{REPO}">github.com/funkyfreedom/openevsys-2026</a>.</p>
    <p>We built it with Claude, in conversation with Daniel D'Esposito, who worked on the original OpenEvsys. It started as a private project to revisit old work, and to make sure that anyone who still wants OpenEvsys has a safe version to use.</p>
  </div>
</section>
<section id="credits">
  <div class="wrap narrow">
    <h2>Credits</h2>
    <p><img src="/elephant.svg" width="42" height="68" alt="The OpenEvsys elephant" class="credit-mark">The first OpenEvsys was built for HURIDOCS by <strong>Respere Lanka</strong>, a software company in Colombo, Sri Lanka. Respere grew out of Sahana, the open source disaster management system created after the 2004 tsunami, and specialised in software for humanitarian work.</p>
    <p>It was led by <strong>Mifan Careem</strong>, co-founder and CTO, and <strong>Pradeeper Dharmendra</strong>, its director. <strong>Joseph (Jo) Fonseka</strong>, Respere's architect, wrote most of the OpenEvsys code, with Nilushan Silva, Kethees S and Mahesh K K S, whose names are still in the original files.</p>
    <p>Respere also drew the logo: an elephant, a symbol of Sri Lanka. We've brought it back for the rebuild, redrawn from the original file so it stays sharp at every size.</p>
    <p class="muted">Respere's website, respere.com, is no longer theirs (the address is now for sale), so we can't link to them. If you know where the Respere team is today, <a href="https://thepowerofdocumentation.org/#contact">tell us</a> and we'll add the link.</p>
  </div>
</section>
"""
reb_ld = {"@context": "https://schema.org", "@graph": [site_ld(), {"@type": "WebPage", "name": "The OpenEvsys 2026 rebuild", "url": D + "/rebuild/"}, crumbs("/rebuild/", "The rebuild")]}

# ---------------- cloudflare ----------------
cloud = f"""
<section class="hero">
  <div class="wrap">
    <p class="kicker">Hosting</p>
    <h1>Why we put it on Cloudflare</h1>
    <p class="lede">The original OpenEvsys aged badly because it needed a server that someone had to keep patched, year after year. So we picked a home with no server to look after.</p>
  </div>
</section>
<section>
  <div class="wrap">
    <div class="grid">
      <div class="card"><h3>No server to patch</h3><p>The app runs on Cloudflare Workers. There's no operating system, web server or PHP version for us to keep updated. Cloudflare does that.</p></div>
      <div class="card"><h3>Protection in front</h3><p>Every page is served over HTTPS, and Cloudflare's network absorbs floods of traffic before they reach the app.</p></div>
      <div class="card"><h3>Data stays in Europe</h3><p>We created the database and the document storage with Cloudflare's EU setting, so records and files are stored and processed in European data centres.</p></div>
      <div class="card"><h3>Backups you can rewind</h3><p>The database can be restored to any minute of the last 30 days on a paid plan (7 on the free one). Useful when something gets deleted by mistake.</p></div>
      <div class="card"><h3>Small running costs</h3><p>A documentation team's installation fits within Cloudflare's free or entry plans. You pay for what people actually use.</p></div>
      <div class="card"><h3>Easy to leave</h3><p>The whole database exports as one SQLite file that opens anywhere. The code is open, so you can move it if you need to.</p></div>
    </div>
  </div>
</section>
<section>
  <div class="wrap narrow">
    <h2>What about logins?</h2>
    <p>Sign-in is part of OpenEvsys 2026 itself: strong password storage, two-step sign-in, sessions that expire, limits on wrong attempts.</p>
    <p>Cloudflare can add a second gate in front. With Cloudflare Access, people have to prove who they are (with their work email or another sign-in their organisation uses) before they even reach the OpenEvsys sign-in page. We'd switch that on for any installation that holds real cases. The demo leaves it off so you can try it.</p>
    <h2>The limits, honestly</h2>
    <p>Hosting on Cloudflare means trusting one company with your data, and that company has to follow the law where it operates. Some groups documenting violations by powerful actors will prefer a server they control. For them, the open code and the SQLite export mean the data can move.</p>
  </div>
</section>
"""
cf_ld = {"@context": "https://schema.org", "@graph": [site_ld(), {"@type": "WebPage", "name": "Why OpenEvsys 2026 runs on Cloudflare", "url": D + "/why-cloudflare/"}, crumbs("/why-cloudflare/", "Why Cloudflare")]}

PAGES = [
    ("/", "OpenEvsys 2026: the violations database, rebuilt safe", "OpenEvsys, the human rights violations database first released in 2009, rebuilt safe for 2026. Try the demo with cases from the Aceh truth commission.", home, home_ld),
    ("/security/", "Security holes in the original OpenEvsys, and the fixes", "What a review of the original OpenEvsys code found (open file uploads, SQL injection, weak passwords) and how OpenEvsys 2026 handles each one.", security, sec_ld),
    ("/rebuild/", "OpenEvsys 2026: a complete rebuild, same methodology", "What the OpenEvsys 2026 rebuild kept (Events methodology, HURIDOCS thesauri) and what's new: two-step sign-in, audit log, Findings page, EU storage.", rebuild, reb_ld),
    ("/why-cloudflare/", "Why OpenEvsys 2026 runs on Cloudflare, and the limits", "Why we host OpenEvsys 2026 on Cloudflare: no server to patch, data kept in the EU, rewindable backups, low costs. Plus the optional extra sign-in gate.", cloud, cf_ld),
]

for path, title, desc, body, ld in PAGES:
    f = OUT / (path.strip("/") + "/index.html" if path != "/" else "index.html")
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(page(path, title, desc, body, ld), encoding="utf-8")
    print(f, len(title), len(desc))

(OUT / "404.html").write_text(page("/404", "Page not found · OpenEvsys 2026", "This page doesn't exist.",
    '<section class="hero"><div class="wrap"><h1>Page not found</h1><p class="lede">That page doesn\'t exist. <a href="/">Go to the home page</a>.</p></div></section>',
    {"@context": "https://schema.org", "@type": "WebPage", "name": "Not found"}).replace('content="index, follow, max-image-preview:large"', 'content="noindex"'), encoding="utf-8")
(OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {D}/sitemap.xml\n")
(OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    "".join(f"  <url><loc>{D}{p}</loc><lastmod>2026-12-11</lastmod></url>\n" for p, *_ in PAGES) + "</urlset>\n")
(OUT / "llms.txt").write_text(f"""# OpenEvsys 2026

> A safe rebuild of OpenEvsys, the Events-methodology database for documenting human rights violations (first released by HURIDOCS in 2009, retired in 2020). Runs on Cloudflare Workers with a SQLite database kept in the EU. The public demo holds 40 events and 85 acts from the findings of the Aceh Truth and Reconciliation Commission, with a Findings page that puts each conclusion next to charts of the cases. Demo sign-in: username {USER}, password {PW}. Code under the AGPL: {REPO}

- [Home and demo]({D}/): what OpenEvsys 2026 is, the demo sign-in, the Aceh cases and the Findings page
- [What we found]({D}/security/): security problems in the original code and what replaced each one
- [The rebuild]({D}/rebuild/): what stayed, what's new, the importer and how it's built
- [Why Cloudflare]({D}/why-cloudflare/): hosting choices, the extra sign-in gate, and the limits
- [The Power of Documentation]({POD}/): the wider project
""")
(OUT / "_headers").write_text("/*\n  Strict-Transport-Security: max-age=31536000; includeSubDomains\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n\n/img/*\n  Cache-Control: public, max-age=2592000\n")
(OUT / "site.webmanifest").write_text(json.dumps({"name": "OpenEvsys 2026", "short_name": "OpenEvsys", "theme_color": "#1d2433", "background_color": "#f7f4ee", "display": "standalone",
    "icons": [{"src": "/icon-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "/icon-512.png", "sizes": "512x512", "type": "image/png"}]}, indent=1))
