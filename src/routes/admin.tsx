/**
 * Administration: users, the audit log and the thesauri. Administrators only.
 *
 * - **Users**: invite people with a role, change roles, suspend accounts, reset passwords and
 *   two-step sign-in. The app never lets the last active administrator be removed.
 * - **Audit log**: every sign-in, change, export, download and print, filterable by person
 *   and action.
 * - **Thesauri**: hide HURIDOCS terms an installation does not use, and add local terms (for
 *   example the districts of a country) to the local lists.
 */

import { back, ctx, newApp } from '../app';
import { hashPassword, randomToken } from '../auth';
import { audit, isAdmin, Row } from '../db';
import { LISTS } from '../model';
import { Csrf, Empty, Tabs } from '../ui';
import { denied, notFound, page } from './common';

export const admin = newApp();
// Every page in this file is for administrators only.
admin.use('*', async (c, next) => {
  if (!isAdmin(c.get('user')!)) return denied(c);
  await next();
});

// The tabs at the top of the admin pages.
const T: [string, string][] = [
  ['/admin', 'Users'],
  ['/admin/audit', 'Audit log'],
  ['/admin/thesauri', 'Thesauri'],
];
// The three roles and what each one may do, as shown on the invitation form.
const ROLES = [
  ['admin', 'Administrator: everything, including users and all confidential records'],
  ['editor', 'Editor: records and changes data'],
  ['viewer', 'Viewer: reads only'],
];

// The list of users, with their role, status, two-step sign-in and last sign-in.
admin.get('/', async (c) => {
  const users = (
    await c.env.DB.prepare(
      'SELECT username, full_name, email, role, status, totp_secret IS NOT NULL AS mfa, last_login FROM users ORDER BY username',
    ).all<Row>()
  ).results;
  return page(
    c,
    'Users',
    <>
      <h1>Administration</h1>
      <Tabs items={T} current="/admin" />
      <div class="head">
        <h2>Users</h2>
        <a class="btn primary" href="/admin/users/new">
          Invite a user
        </a>
      </div>
      <div class="tablewrap">
        <table class="list">
          <thead>
            <tr>
              <th>User</th>
              <th>Role</th>
              <th>Status</th>
              <th>Two-step</th>
              <th>Last sign-in</th>
            </tr>
          </thead>
          <tbody>
            {users.map((x) => (
              <tr>
                <td>
                  <a href={`/admin/users/${encodeURIComponent(x.username)}`}>
                    {x.full_name || x.username}
                  </a>
                  <br />
                  <small class="muted">{x.username}</small>
                </td>
                <td>{x.role}</td>
                <td>{x.status}</td>
                <td>{x.mfa ? 'On' : 'Off'}</td>
                <td>{x.last_login ?? 'never'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>,
  );
});

// The invitation form.
admin.get('/users/new', (c) =>
  page(
    c,
    'Invite a user',
    <section class="card narrow">
      <h1>Invite a user</h1>
      <form method="post" action="/admin/users/new">
        <Csrf ctx={ctx(c)} />
        <div class="field">
          <label for="u">Username</label>
          <input id="u" name="username" pattern="[a-z0-9_.\-]{3,40}" required />
          <small class="hint">Lower-case letters, numbers, dot, dash.</small>
        </div>
        <div class="field">
          <label for="n">Full name</label>
          <input id="n" name="full_name" />
        </div>
        <div class="field">
          <label for="e">Email (for your records; nothing is sent)</label>
          <input id="e" type="email" name="email" />
        </div>
        <fieldset class="field">
          <legend>Role</legend>
          {ROLES.map(([k, l]) => (
            <label class="radio">
              <input type="radio" name="role" value={k} checked={k === 'editor'} /> {l}
            </label>
          ))}
        </fieldset>
        <div class="actions">
          <button class="primary">Create user</button>
        </div>
      </form>
    </section>,
  ),
);
/**
 * Creates a user with a random temporary password, shown once to the administrator to pass on. The
 * user must replace it at first sign-in. There is no email sending: the administrator hands the
 * password over by a channel they trust.
 */
admin.post('/users/new', async (c) => {
  const f = await c.req.formData();
  const username = String(f.get('username') ?? '')
    .trim()
    .toLowerCase();
  const role = String(f.get('role'));
  if (!/^[a-z0-9._-]{3,40}$/.test(username) || !ROLES.some(([k]) => k === role))
    return page(
      c,
      'Check the form',
      <section class="card narrow">
        <p class="error">Check the username and role, then try again.</p>
        <a href="/admin/users/new">Back</a>
      </section>,
      400,
    );
  if (await c.env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first())
    return page(
      c,
      'Taken',
      <section class="card narrow">
        <p class="error">That username is already taken.</p>
        <a href="/admin/users/new">Back</a>
      </section>,
      400,
    );
  const temp = randomToken(12);
  await c.env.DB.prepare(
    'INSERT INTO users (username, full_name, email, pw_hash, role, must_change_pw) VALUES (?,?,?,?,?,1)',
  )
    .bind(
      username,
      String(f.get('full_name') ?? '').slice(0, 200),
      String(f.get('email') ?? '').slice(0, 200),
      await hashPassword(temp),
      role,
    )
    .run();
  await audit(c.env, c.get('user'), 'user_create', 'user', username, role);
  return page(c, 'User created', <TempPw username={username} temp={temp} />);
});
// Shows a temporary password once, with a warning that it will not be shown again.
const TempPw = ({ username, temp }: { username: string; temp: string }) => (
  <section class="card narrow">
    <h1>Give these to {username}</h1>
    <p>
      Share the temporary password in person or through a secure channel. It is shown only once.
      They will choose their own password at first sign-in.
    </p>
    <dl class="facts">
      <dt>Username</dt>
      <dd>
        <code>{username}</code>
      </dd>
      <dt>Temporary password</dt>
      <dd>
        <code class="key">{temp}</code>
      </dd>
    </dl>
    <p>
      <a href="/admin">Back to users</a>
    </p>
  </section>
);

// One user's settings page.
admin.get('/users/:u', async (c) => {
  const x = await c.env.DB.prepare('SELECT * FROM users WHERE username = ?')
    .bind(c.req.param('u'))
    .first<Row>();
  if (!x) return notFound(c);
  const base = `/admin/users/${encodeURIComponent(x.username)}`;
  return page(
    c,
    x.username,
    <>
      <p class="crumbs">
        <a href="/admin">Users</a>
      </p>
      <h1>{x.full_name || x.username}</h1>
      <section class="card">
        <form method="post" action={base}>
          <Csrf ctx={ctx(c)} />
          <div class="field">
            <label for="n">Full name</label>
            <input id="n" name="full_name" value={x.full_name ?? ''} />
          </div>
          <div class="field">
            <label for="e">Email</label>
            <input id="e" type="email" name="email" value={x.email ?? ''} />
          </div>
          <fieldset class="field">
            <legend>Role</legend>
            {ROLES.map(([k, l]) => (
              <label class="radio">
                <input type="radio" name="role" value={k} checked={k === x.role} /> {l}
              </label>
            ))}
          </fieldset>
          <fieldset class="field">
            <legend>Status</legend>
            <label class="radio">
              <input type="radio" name="status" value="active" checked={x.status === 'active'} />{' '}
              Active
            </label>
            <label class="radio">
              <input type="radio" name="status" value="suspended" checked={x.status !== 'active'} />{' '}
              Suspended (cannot sign in; their records stay)
            </label>
          </fieldset>
          <div class="actions">
            <button class="primary">Save</button>
          </div>
        </form>
      </section>
      <section class="card">
        <h2>Reset</h2>
        <form method="post" action={`${base}/reset`} class="inline">
          <Csrf ctx={ctx(c)} />
          <button>Give a new temporary password</button>
        </form>{' '}
        {x.totp_secret && (
          <form method="post" action={`${base}/reset2fa`} class="inline">
            <Csrf ctx={ctx(c)} />
            <button>Turn off their two-step sign-in</button>
          </form>
        )}
        <p class="muted">Both sign the user out everywhere.</p>
      </section>
    </>,
  );
});
// True if `username` is the only active administrator left. Used to stop an installation from locking itself out.
async function lastAdmin(c: any, username: string) {
  const r = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active' AND username <> ?",
  )
    .bind(username)
    .first();
  return (r?.n ?? 0) === 0;
}
/**
 * Saves a user's name, email, role and status. If the role changes or the account is suspended,
 * the user's sessions end at once, so the change applies immediately.
 */
admin.post('/users/:u', async (c) => {
  const username = c.req.param('u');
  const f = await c.req.formData();
  const x = await c.env.DB.prepare('SELECT * FROM users WHERE username = ?')
    .bind(username)
    .first<Row>();
  if (!x) return notFound(c);
  const role = String(f.get('role'));
  const status = String(f.get('status')) === 'active' ? 'active' : 'suspended';
  if (!ROLES.some(([k]) => k === role)) return notFound(c);
  if (
    x.role === 'admin' &&
    (role !== 'admin' || status !== 'active') &&
    (await lastAdmin(c, username))
  )
    return page(
      c,
      'Not changed',
      <section class="card narrow">
        <p class="error">
          This is the last active administrator. Make someone else an administrator first.
        </p>
        <a href={`/admin/users/${encodeURIComponent(username)}`}>Back</a>
      </section>,
      400,
    );
  const s = [
    c.env.DB.prepare(
      'UPDATE users SET full_name = ?, email = ?, role = ?, status = ? WHERE username = ?',
    ).bind(
      String(f.get('full_name') ?? '').slice(0, 200),
      String(f.get('email') ?? '').slice(0, 200),
      role,
      status,
      username,
    ),
  ];
  if (status !== 'active' || role !== x.role)
    s.push(c.env.DB.prepare('DELETE FROM sessions WHERE username = ?').bind(username));
  await c.env.DB.batch(s);
  await audit(c.env, c.get('user'), 'user_update', 'user', username, `${role}/${status}`);
  return back(c, '/admin', 'user');
});
// Gives a user a new temporary password and signs them out everywhere.
admin.post('/users/:u/reset', async (c) => {
  const username = c.req.param('u');
  if (!(await c.env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first()))
    return notFound(c);
  const temp = randomToken(12);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET pw_hash = ?, must_change_pw = 1 WHERE username = ?').bind(
      await hashPassword(temp),
      username,
    ),
    c.env.DB.prepare('DELETE FROM sessions WHERE username = ?').bind(username),
  ]);
  await audit(c.env, c.get('user'), 'user_reset_pw', 'user', username);
  return page(c, 'New password', <TempPw username={username} temp={temp} />);
});
// For a user who lost their phone: removes two-step sign-in so they can set it up again.
admin.post('/users/:u/reset2fa', async (c) => {
  const username = c.req.param('u');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET totp_secret = NULL WHERE username = ?').bind(username),
    c.env.DB.prepare('DELETE FROM sessions WHERE username = ?').bind(username),
  ]);
  await audit(c.env, c.get('user'), 'user_reset_mfa', 'user', username);
  return back(c, '/admin', 'user');
});

// The audit log, newest first, filtered by user and action. Filter values are bound as parameters.
admin.get('/audit', async (c) => {
  const who = (c.req.query('user') ?? '').slice(0, 60);
  const what = (c.req.query('action') ?? '').slice(0, 40);
  const where: string[] = [];
  const p: unknown[] = [];
  if (who) {
    where.push('username = ?');
    p.push(who);
  }
  if (what) {
    where.push('action = ?');
    p.push(what);
  }
  const rows = (
    await c.env.DB.prepare(
      `SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 500`,
    )
      .bind(...p)
      .all<Row>()
  ).results;
  const actions = [
    'create',
    'update',
    'delete',
    'view',
    'download',
    'export',
    'print',
    'login',
    'login_failed',
    'access',
    'user_create',
    'user_update',
  ];
  return page(
    c,
    'Audit log',
    <>
      <h1>Administration</h1>
      <Tabs items={T} current="/admin/audit" />
      <form method="get" class="rowform">
        <label class="sr" for="who">
          User
        </label>
        <input id="who" name="user" value={who} placeholder="username" />
        <label class="sr" for="act">
          Action
        </label>
        <select id="act" name="action">
          <option value="">(all actions)</option>
          {actions.map((a) => (
            <option selected={a === what}>{a}</option>
          ))}
        </select>
        <button>Filter</button>
      </form>
      <div class="tablewrap">
        <table class="list">
          <thead>
            <tr>
              <th>When (UTC)</th>
              <th>Who</th>
              <th>Action</th>
              <th>Record</th>
              <th>Detail</th>
              <th>IP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr>
                <td>{r.at}</td>
                <td>{r.username}</td>
                <td>{r.action}</td>
                <td>
                  {r.entity} {r.record}
                </td>
                <td>{r.detail}</td>
                <td>{r.ip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <Empty>No entries.</Empty>}
    </>,
  );
});

// The list of thesauri, with how many terms each has and how many are hidden.
admin.get('/thesauri', async (c) => {
  const counts = (
    await c.env.DB.prepare(
      'SELECT list_code, COUNT(*) AS n, SUM(visible) AS v FROM vocab GROUP BY list_code ORDER BY list_code',
    ).all<Row>()
  ).results;
  return page(
    c,
    'Thesauri',
    <>
      <h1>Administration</h1>
      <Tabs items={T} current="/admin/thesauri" />
      <p>
        The HURIDOCS micro-thesauri, as shipped with OpenEvsys. Lists 61 to 69 are for your own
        local terms. Hide a term to take it out of the forms; records that already use it keep it.
      </p>
      <div class="tablewrap">
        <table class="list">
          <thead>
            <tr>
              <th>No.</th>
              <th>List</th>
              <th class="num">Terms</th>
              <th class="num">Shown</th>
            </tr>
          </thead>
          <tbody>
            {counts.map((r) => (
              <tr>
                <td>{r.list_code}</td>
                <td>
                  <a href={`/admin/thesauri/${r.list_code}`}>{LISTS[r.list_code] ?? r.list_code}</a>
                </td>
                <td class="num">{r.n}</td>
                <td class="num">{r.v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>,
  );
});
// One thesaurus: tick the terms this installation uses.
admin.get('/thesauri/:list', async (c) => {
  const list = Number(c.req.param('list'));
  if (!LISTS[list]) return notFound(c);
  const terms = (
    await c.env.DB.prepare(
      'SELECT vocab_number, en, fr, es, visible, level FROM vocab WHERE list_code = ? ORDER BY huri_code, term_order',
    )
      .bind(list)
      .all<Row>()
  ).results;
  const local = list >= 61;
  return page(
    c,
    LISTS[list],
    <>
      <p class="crumbs">
        <a href="/admin/thesauri">Thesauri</a>
      </p>
      <h1>
        {list}. {LISTS[list]}
      </h1>
      {local && (
        <form method="post" action={`/admin/thesauri/${list}/add`} class="card rowform">
          <Csrf ctx={ctx(c)} />
          <label for="en">New local term</label>
          <input id="en" name="en" required maxlength={300} />
          <button>Add</button>
        </form>
      )}
      {terms.length === 0 ? (
        <Empty>No terms in this list yet.</Empty>
      ) : (
        <form method="post" action={`/admin/thesauri/${list}`}>
          <Csrf ctx={ctx(c)} />
          <div class="tablewrap">
            <table class="list">
              <thead>
                <tr>
                  <th>Shown</th>
                  <th>English</th>
                  <th>Français</th>
                  <th>Español</th>
                </tr>
              </thead>
              <tbody>
                {terms.map((t) => (
                  <tr>
                    <td>
                      <input
                        type="checkbox"
                        name="v"
                        value={t.vocab_number}
                        checked={!!t.visible}
                        aria-label={`Show ${t.en}`}
                      />
                    </td>
                    <td>
                      {'  '.repeat(Math.max(0, t.level))}
                      {t.en}
                    </td>
                    <td>{t.fr}</td>
                    <td>{t.es}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div class="actions">
            <button class="primary">Save which terms are shown</button>
          </div>
        </form>
      )}
    </>,
  );
});
/**
 * Saves which terms of a thesaurus are shown in forms. Hidden terms stay in the database, so
 * records that already use them still read correctly.
 */
admin.post('/thesauri/:list', async (c) => {
  const list = Number(c.req.param('list'));
  if (!LISTS[list]) return notFound(c);
  const shown = (await c.req.formData())
    .getAll('v')
    .map(String)
    .filter((v) => /^\d{1,14}$/.test(v));
  const s = [c.env.DB.prepare('UPDATE vocab SET visible = 0 WHERE list_code = ?').bind(list)];
  for (let i = 0; i < shown.length; i += 90) {
    const ch = shown.slice(i, i + 90);
    s.push(
      c.env.DB.prepare(
        `UPDATE vocab SET visible = 1 WHERE list_code = ? AND vocab_number IN (${ch.map(() => '?').join(',')})`,
      ).bind(list, ...ch),
    );
  }
  await c.env.DB.batch(s);
  await audit(c.env, c.get('user'), 'thesaurus', 'vocab', String(list));
  return back(c, `/admin/thesauri/${list}`);
});
/**
 * Adds a local term to one of the local lists (list numbers 61 and up, which HURIDOCS left for
 * each installation's own geography and categories). The standard HURIDOCS lists cannot be
 * extended, so data stays comparable across installations.
 *
 * Term numbers follow the HURIDOCS pattern: 12 digits of position plus 2 digits of list number.
 */
admin.post('/thesauri/:list/add', async (c) => {
  const list = Number(c.req.param('list'));
  if (!LISTS[list] || list < 61) return notFound(c);
  const en = String((await c.req.formData()).get('en') ?? '')
    .trim()
    .slice(0, 300);
  if (!en) return back(c, `/admin/thesauri/${list}`);
  const max = await c.env.DB.prepare(
    'SELECT COUNT(*) AS n, MAX(CAST(substr(vocab_number, 1, 12) AS INTEGER)) AS top FROM vocab WHERE list_code = ?',
  )
    .bind(list)
    .first<Row>();
  const seq = (max?.n ?? 0) + 1;
  // Local terms get numbers above every existing one in the list, so they never collide.
  const huri = String(Math.max(seq * 10_000_000_000, (max?.top ?? 0) + 10_000_000_000)).padStart(
    12,
    '0',
  );
  const num = huri + String(list).padStart(2, '0');
  await c.env.DB.prepare(
    'INSERT INTO vocab (vocab_number, huri_code, list_code, en, visible, term_order, level) VALUES (?,?,?,?,1,?,0)',
  )
    .bind(num, huri, list, en, seq)
    .run();
  await audit(c.env, c.get('user'), 'thesaurus_add', 'vocab', num, en);
  return back(c, `/admin/thesauri/${list}`);
});
