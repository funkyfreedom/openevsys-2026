/**
 * The entry point: what happens to every request before it reaches a page.
 *
 * Requests pass through these steps, in order:
 *
 * 1. **ensureSchema**: on the very first request of a new installation, create the tables and
 *    load the 4,524 thesaurus terms.
 * 2. **Security headers**: tell the browser to run only this site's own scripts and styles, never
 *    show the app inside another site's frame, and always use HTTPS.
 * 3. **CSRF part 1**: refuse any change (POST) that comes from another website.
 * 4. **Session**: read the sign-in cookie, load the user, check the form's CSRF token, and send
 *    anyone not signed in to the sign-in page.
 * 5. **The page itself**: one of the sections mounted at the bottom of this file
 *    (`routes/events.tsx`, `routes/persons.tsx`...).
 *
 * This file also holds the pages that work before anyone is signed in: sign-in, two-step
 * sign-in, first-time setup, the accessibility statement and the About page.
 */

import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { AppEnv, C, ctx, ip, newApp } from './app';
import {
  hashPassword,
  passwordProblem,
  randomToken,
  sha256,
  verifyPassword,
  verifyTotp,
} from './auth';
import { audit, DEMO_USER, Env, User } from './db';
import { Csrf, Layout } from './ui';
import { events } from './routes/events';
import { persons } from './routes/persons';
import { documents } from './routes/documents';
import { analysis } from './routes/analysis';
import { findings, FINDINGS_SCHEMA } from './routes/findings';
import { admin } from './routes/admin';
import { account } from './routes/account';
import { dashboard } from './routes/dashboard';
import { SCHEMA, VOCAB } from './schema.gen';

// The session cookie. The "__Host-" prefix makes browsers accept it only over HTTPS, only from
// this exact site and only for the whole site, so it cannot be planted by a subdomain.
const COOKIE = '__Host-oe';
// Sessions end after 12 hours; people sign in again each working day.
const SESSION_HOURS = 12;
// Pages anyone can open without signing in. Everything else requires a signed-in user.
const PUBLIC = new Set(['/login', '/login/2fa', '/setup', '/accessibility', '/about']);

const app = newApp();

// First start of a new installation: create the tables and load the thesauri.
// The check runs once per server instance; after that `schemaReady` skips it.
// The Findings tables are created separately with CREATE TABLE IF NOT EXISTS, so
// installations made before that page existed get them too.
let schemaReady = false;
async function ensureSchema(env: Env) {
  if (schemaReady) return;
  const has = await env.DB.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'audit_log'",
  ).first();
  if (!has) await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM vocab').first<{ n: number }>();
  if (!n?.n) await env.DB.batch(VOCAB.map((s) => env.DB.prepare(s)));
  await env.DB.batch(FINDINGS_SCHEMA.map((s) => env.DB.prepare(s)));
  schemaReady = true;
}
app.use('*', async (c, next) => {
  await ensureSchema(c.env);
  await next();
});

// Security headers on every response.
// - Content-Security-Policy: only this site's own scripts, styles and images may load. Even if
//   someone managed to save a <script> in a record, the browser would refuse to run it.
// - X-Frame-Options and frame-ancestors: the app cannot be shown inside another site's frame,
//   which blocks tricks that make you click buttons you can't see.
// - Cache-Control no-store: pages with case data are never kept in shared caches.
// - Strict-Transport-Security: browsers use HTTPS only, for a year.
app.use('*', async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'same-origin'); // no-referrer would make browsers send Origin: null on form posts
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (!h.has('Cache-Control')) h.set('Cache-Control', 'no-store');
  if (new URL(c.req.url).protocol === 'https:')
    h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
});

// CSRF protection, part 1 of 2: requests that change something must come from this site.
// A "cross-site request forgery" is another website making your browser send a form here while
// you are signed in. Browsers say where a request comes from in the Origin header; anything
// that is not this site is refused.
app.use('*', async (c, next) => {
  if (!['GET', 'HEAD'].includes(c.req.method)) {
    const self = new URL(c.req.url).origin;
    const origin =
      c.req.header('origin') ??
      (c.req.header('referer') ? new URL(c.req.header('referer')!).origin : null);
    if (origin !== self) return c.text('Request refused: it did not come from this site.', 403);
  }
  await next();
});

// Session: who is signed in.
// The cookie holds a random token; the database stores only its SHA-256 hash, so a leaked copy
// of the database cannot be used to sign in. A user with two-step sign-in counts as signed in
// only after entering the code (`mfa_ok`).
app.use('*', async (c, next) => {
  c.set('user', null);
  c.set('csrf', '');
  c.set('sessionHash', null);
  const token = getCookie(c, COOKIE);
  if (token) {
    const th = await sha256(token);
    const s = await c.env.DB.prepare(
      "SELECT s.*, u.username AS u, u.full_name, u.role, u.lang, u.totp_secret, u.must_change_pw, u.status FROM sessions s JOIN users u ON u.username = s.username WHERE s.token_hash = ? AND s.expires_at > datetime('now')",
    )
      .bind(th)
      .first<any>();
    if (s && s.status === 'active') {
      c.set('sessionHash', th);
      c.set('csrf', s.csrf);
      if (s.mfa_ok || !s.totp_secret) {
        c.set('user', {
          username: s.u,
          full_name: s.full_name,
          role: s.role,
          lang: s.lang,
          totp_secret: s.totp_secret,
          must_change_pw: s.must_change_pw,
        });
      }
    }
  }
  const path = new URL(c.req.url).pathname;
  // CSRF protection, part 2 of 2: every form of a signed-in user carries the session's secret
  // token (see `Csrf` in ui.tsx). Another website cannot know it, so it cannot forge the form.
  // Only form posts are accepted; any other kind of request body is refused.
  if (!['GET', 'HEAD'].includes(c.req.method) && c.get('sessionHash')) {
    const ct = c.req.header('content-type') ?? '';
    if (ct.includes('form')) {
      const form = await c.req.raw.clone().formData();
      if (form.get('_csrf') !== c.get('csrf'))
        return c.text(
          'Request refused: the form expired. Go back, reload the page and try again.',
          403,
        );
    } else return c.text('Unsupported request.', 415);
  }
  if (!PUBLIC.has(path) && !c.get('user')) {
    if (c.get('sessionHash') && path !== '/logout') return c.redirect('/login/2fa');
    if (path === '/logout') return c.redirect('/login');
    return c.redirect('/login');
  }
  const u = c.get('user');
  if (u?.must_change_pw && !['/account/password', '/logout'].includes(path))
    return c.redirect('/account/password');
  await next();
});

// ---------- Sign in ----------
/**
 * True when any of `keys` has 8 or more failed attempts in the last 15 minutes.
 *
 * Keys name what is being limited: `u:<username>` (one account), `ip:<address>` (one visitor),
 * `2fa:<username>` and `setup:<address>`. Limiting both the account and the address stops someone
 * from trying many passwords on one account, or one password on many accounts.
 */
async function tooManyAttempts(env: Env, keys: string[]) {
  for (const k of keys) {
    const r = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > datetime('now','-15 minutes')",
    )
      .bind(k)
      .first<{ n: number }>();
    if ((r?.n ?? 0) >= 8) return true;
  }
  return false;
}

// The sign-in form. `error` is one of a few fixed messages, never text from the request.
const LoginPage = ({ c, error }: { c: C; error?: string }) => (
  <Layout ctx={{ ...ctx(c), user: null }} title="Sign in">
    <section class="auth card">
      <h1>Sign in</h1>
      <p class="muted">
        OpenEvsys 2026 holds sensitive human rights information. Only invited users can sign in.
      </p>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <form method="post" action="/login">
        <div class="field">
          <label for="u">Username</label>
          <input id="u" name="username" autocomplete="username" required autofocus />
        </div>
        <div class="field">
          <label for="p">Password</label>
          <input id="p" name="password" type="password" autocomplete="current-password" required />
        </div>
        <div class="actions">
          <button class="primary">Sign in</button>
        </div>
      </form>
    </section>
  </Layout>
);

// A new installation has no users yet, so the sign-in page sends you to setup instead.
app.get('/login', async (c) => {
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  if (!n?.n) return c.redirect('/setup');
  return c.html(<LoginPage c={c} />);
});

/**
 * Checks a username and password and starts a session.
 *
 * The same message is shown for an unknown user and a wrong password, so the form cannot be used
 * to find out which usernames exist. On success the browser receives a random session token; the
 * database keeps only its hash. If the user has two-step sign-in, the session starts half-signed-
 * in (`mfa_ok = 0`) until the code is entered.
 */
app.post('/login', async (c) => {
  const f = await c.req.formData();
  const username = String(f.get('username') ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 60);
  const password = String(f.get('password') ?? '');
  // The demo password is public. Failed tries on the demo account count per address only, so
  // nobody can lock it for everyone else by typing wrong passwords on purpose.
  const keys = username === DEMO_USER ? [`ip:${ip(c)}`] : [`u:${username}`, `ip:${ip(c)}`];
  const generic = 'Wrong username or password.';
  if (await tooManyAttempts(c.env, keys))
    return c.html(
      <LoginPage c={c} error="Too many attempts. Wait 15 minutes and try again." />,
      429,
    );
  const u = await c.env.DB.prepare('SELECT * FROM users WHERE username = ?')
    .bind(username)
    .first<any>();
  // Always run the slow password check, even for an unknown user (against a dummy hash), so the
  // response time does not reveal whether the username exists.
  const ok = await verifyPassword(
    password,
    u?.pw_hash ??
      'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  );
  if (!u || !ok || u.status !== 'active') {
    await c.env.DB.batch(
      keys.map((k) => c.env.DB.prepare('INSERT INTO login_attempts (key) VALUES (?)').bind(k)),
    );
    await audit(c.env, null, 'login_failed', 'user', username, undefined, ip(c));
    return c.html(<LoginPage c={c} error={generic} />, 401);
  }
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_HOURS * 3600_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')"),
    c.env.DB.prepare("DELETE FROM login_attempts WHERE at < datetime('now','-1 day')"),
    c.env.DB.prepare(
      'INSERT INTO sessions (token_hash, username, csrf, mfa_ok, expires_at, ip) VALUES (?,?,?,?,?,?)',
    ).bind(await sha256(token), u.username, randomToken(24), u.totp_secret ? 0 : 1, expires, ip(c)),
    c.env.DB.prepare("UPDATE users SET last_login = datetime('now') WHERE username = ?").bind(
      u.username,
    ),
  ]);
  setCookie(c, COOKIE, token, {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Strict',
    maxAge: SESSION_HOURS * 3600,
  });
  await audit(c.env, u, 'login', 'user', u.username, undefined, ip(c));
  return c.redirect(u.totp_secret ? '/login/2fa' : '/');
});

// The second step for users with two-step sign-in: the 6-digit code from their app.
const TwoFaPage = ({ c, error }: { c: C; error?: string }) => (
  <Layout ctx={{ ...ctx(c), user: null }} title="Two-step sign-in">
    <section class="auth card">
      <h1>Enter your code</h1>
      <p class="muted">Open your authenticator app and type the 6-digit code for OpenEvsys.</p>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <form method="post" action="/login/2fa">
        <Csrf ctx={ctx(c)} />
        <div class="field">
          <label for="code">Code</label>
          <input
            id="code"
            name="code"
            inputmode="numeric"
            autocomplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            required
            autofocus
          />
        </div>
        <div class="actions">
          <button class="primary">Continue</button>
        </div>
      </form>
    </section>
  </Layout>
);

app.get('/login/2fa', (c) =>
  c.get('sessionHash') ? c.html(<TwoFaPage c={c} />) : c.redirect('/login'),
);
/**
 * Checks the 6-digit code and completes the sign-in. Wrong codes count towards the same 15-minute
 * limit as passwords.
 */
app.post('/login/2fa', async (c) => {
  const th = c.get('sessionHash');
  if (!th) return c.redirect('/login');
  const s = await c.env.DB.prepare(
    'SELECT s.username, u.totp_secret FROM sessions s JOIN users u ON u.username = s.username WHERE s.token_hash = ?',
  )
    .bind(th)
    .first<any>();
  const key = `2fa:${s?.username}`;
  if (await tooManyAttempts(c.env, [key]))
    return c.html(<TwoFaPage c={c} error="Too many attempts. Wait 15 minutes." />, 429);
  const f = await c.req.formData();
  if (s?.totp_secret && (await verifyTotp(s.totp_secret, String(f.get('code') ?? '')))) {
    // New token after the second step, so a stolen half-signed-in cookie is useless.
    const token = randomToken();
    await c.env.DB.prepare('UPDATE sessions SET token_hash = ?, mfa_ok = 1 WHERE token_hash = ?')
      .bind(await sha256(token), th)
      .run();
    setCookie(c, COOKIE, token, {
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Strict',
      maxAge: SESSION_HOURS * 3600,
    });
    return c.redirect('/');
  }
  await c.env.DB.prepare('INSERT INTO login_attempts (key) VALUES (?)').bind(key).run();
  return c.html(
    <TwoFaPage c={c} error="That code did not work. Check the time on your phone and try again." />,
    401,
  );
});

// Signing out deletes the session from the database, so the cookie stops working everywhere.
app.post('/logout', async (c) => {
  const th = c.get('sessionHash');
  if (th) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(th).run();
  deleteCookie(c, COOKIE, { path: '/', secure: true });
  return c.redirect('/login');
});

// ---------- First run: create the first admin (needs the SETUP_TOKEN secret) ----------
// The form that creates the first administrator of a new installation.
const SetupPage = ({ c, error }: { c: C; error?: string }) => (
  <Layout ctx={{ ...ctx(c), user: null }} title="Set up">
    <section class="auth card">
      <h1>Set up OpenEvsys 2026</h1>
      <p>
        Create the first administrator. You need the setup token you stored as the{' '}
        <code>SETUP_TOKEN</code> secret when installing.
      </p>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      <form method="post" action="/setup">
        <div class="field">
          <label for="t">Setup token</label>
          <input id="t" name="token" type="password" required />
        </div>
        <div class="field">
          <label for="u">Username</label>
          <input id="u" name="username" pattern="[a-z0-9_.\-]{3,40}" required />
          <small class="hint">Lower-case letters, numbers, dot, dash. 3 to 40 characters.</small>
        </div>
        <div class="field">
          <label for="n">Full name</label>
          <input id="n" name="full_name" />
        </div>
        <div class="field">
          <label for="p">Password</label>
          <input
            id="p"
            name="password"
            type="password"
            minlength={12}
            autocomplete="new-password"
            required
          />
          <small class="hint">At least 12 characters. A short sentence works well.</small>
        </div>
        <div class="actions">
          <button class="primary">Create administrator</button>
        </div>
      </form>
    </section>
  </Layout>
);
// Setup is only possible while there are no users at all; after that it is closed for good.
async function hasUsers(env: Env) {
  return (
    ((await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>())?.n ?? 0) > 0
  );
}
app.get('/setup', async (c) =>
  (await hasUsers(c.env)) ? c.redirect('/login') : c.html(<SetupPage c={c} />),
);
/**
 * Creates the first administrator.
 *
 * It needs the `SETUP_TOKEN` secret set when installing, so a stranger who finds a fresh
 * installation before its owner cannot take it over. Both tokens are hashed before they are
 * compared, so the comparison takes the same time whatever was typed.
 */
app.post('/setup', async (c) => {
  if (await hasUsers(c.env)) return c.redirect('/login');
  const f = await c.req.formData();
  if (await tooManyAttempts(c.env, [`setup:${ip(c)}`]))
    return c.html(<SetupPage c={c} error="Too many attempts. Wait 15 minutes." />, 429);
  const tok = String(f.get('token') ?? '');
  if (
    !c.env.SETUP_TOKEN ||
    c.env.SETUP_TOKEN.length < 16 ||
    (await sha256(tok)) !== (await sha256(c.env.SETUP_TOKEN))
  ) {
    await c.env.DB.prepare('INSERT INTO login_attempts (key) VALUES (?)')
      .bind(`setup:${ip(c)}`)
      .run();
    return c.html(
      <SetupPage
        c={c}
        error="The setup token is wrong, or no SETUP_TOKEN secret (16+ characters) is set."
      />,
      403,
    );
  }
  const username = String(f.get('username') ?? '')
    .trim()
    .toLowerCase();
  const pw = String(f.get('password') ?? '');
  if (!/^[a-z0-9._-]{3,40}$/.test(username))
    return c.html(
      <SetupPage c={c} error="Choose a username of 3 to 40 lower-case letters or numbers." />,
      400,
    );
  const prob = passwordProblem(pw);
  if (prob) return c.html(<SetupPage c={c} error={prob} />, 400);
  await c.env.DB.prepare(
    "INSERT INTO users (username, full_name, pw_hash, role) VALUES (?,?,?, 'admin')",
  )
    .bind(username, String(f.get('full_name') ?? '').slice(0, 200), await hashPassword(pw))
    .run();
  await audit(c.env, null, 'setup', 'user', username, undefined, ip(c));
  return c.redirect('/login');
});

// ---------- Public pages ----------
// The accessibility statement, linked from every page's footer.
app.get('/accessibility', (c) =>
  c.html(
    <Layout ctx={ctx(c)} title="Accessibility">
      <article class="prose card">
        <h1>Accessibility statement</h1>
        <p>
          OpenEvsys 2026 aims to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level
          AA.
        </p>
        <ul>
          <li>
            Every page works with a keyboard alone, with a "Skip to content" link and visible focus.
          </li>
          <li>Forms have written labels; errors are announced to screen readers.</li>
          <li>
            Text and controls keep a contrast ratio of at least 4.5:1, and pages reflow on phones
            and at 200% zoom.
          </li>
          <li>
            Charts are plain tables with the numbers written out, so screen readers can read them.
          </li>
        </ul>
        <p>
          Known limit: long thesaurus lists are standard select boxes with a filter field; they can
          take a while to scroll with a screen reader. Typing in the filter field narrows them.
        </p>
        <p>If something does not work for you, tell the administrator of your installation.</p>
      </article>
    </Layout>,
  ),
);
// The About page: where OpenEvsys comes from, and credits.
app.get('/about', (c) =>
  c.html(
    <Layout ctx={ctx(c)} title="About">
      <article class="prose card">
        <h1>About OpenEvsys 2026</h1>
        <p>
          OpenEvsys (Open Events System) was a free, open-source database for documenting human
          rights violations, built by HURIDOCS on the Events methodology: who did what to whom. It
          was released in 2009 and retired by HURIDOCS in 2020.
        </p>
        <p>
          OpenEvsys 2026 is an independent rebuild. It keeps the Events data model and the HURIDOCS
          micro-thesauri, and replaces the old code with a modern, safer application. It is not
          maintained or endorsed by HURIDOCS.
        </p>
        <p>
          The first OpenEvsys was built for HURIDOCS by Respere Lanka, a software company in
          Colombo, Sri Lanka. Respere also drew the logo, the elephant, a symbol of Sri Lanka, which
          this rebuild has brought back.
        </p>
        <p>
          For a mature, actively maintained documentation tool, look at{' '}
          <a href="https://uwazi.io" rel="noopener">
            Uwazi
          </a>{' '}
          by HURIDOCS.
        </p>
      </article>
    </Layout>,
  ),
);

// ---------- The sections of the app, each in its own file under src/routes/ ----------
app.route('/', dashboard);
app.route('/events', events);
app.route('/persons', persons);
app.route('/documents', documents);
app.route('/analysis', analysis);
app.route('/findings', findings);
app.route('/admin', admin);
app.route('/account', account);

// One message for "does not exist" and "not allowed", so a confidential record's existence is
// never revealed.
app.notFound((c) =>
  c.html(
    <Layout ctx={ctx(c)} title="Not found">
      <section class="card">
        <h1>Not found</h1>
        <p>That page or record does not exist, or you do not have access to it.</p>
        <p>
          <a href="/">Back to the dashboard</a>
        </p>
      </section>
    </Layout>,
    404,
  ),
);
// Unexpected errors are logged for the administrator; the user sees a plain message, never the error details.
app.onError((err, c) => {
  console.error(err);
  return c.html(
    <Layout ctx={ctx(c)} title="Error">
      <section class="card">
        <h1>Something went wrong</h1>
        <p>The error has been logged. Nothing was saved from the last step.</p>
      </section>
    </Layout>,
    500,
  );
});

export default app;
export type { AppEnv };
