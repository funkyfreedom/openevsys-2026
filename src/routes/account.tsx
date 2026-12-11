import { back, ctx, newApp } from '../app';
import { hashPassword, newTotpSecret, passwordProblem, verifyPassword, verifyTotp } from '../auth';
import { audit, isDemo } from '../db';
import { Csrf } from '../ui';
import { page } from './common';

export const account = newApp();

// The public demo account is shared, so nobody may change its password or sign-in settings.
account.use('*', async (c, next) => {
  if (c.req.method === 'POST' && isDemo(c.get('user')) && c.req.path !== '/account/lang')
    return page(c, 'Demo account', <section class="card narrow"><h1>This is the shared demo account</h1><p>Its password and sign-in settings stay as they are, so everyone can use it.</p><p><a href="/account">Back</a></p></section>, 403);
  await next();
});

account.get('/', async (c) => {
  const u = c.get('user')!;
  return page(c, 'Your account', (
    <>
      <h1>Your account</h1>
      <section class="card"><dl class="facts"><dt>Username</dt><dd>{u.username}</dd><dt>Name</dt><dd>{u.full_name}</dd><dt>Role</dt><dd>{u.role}</dd><dt>Two-step sign-in</dt><dd>{u.totp_secret ? 'On' : 'Off'}</dd></dl></section>
      <section class="card"><h2>Thesaurus language</h2>
        <form method="post" action="/account/lang" class="rowform"><Csrf ctx={ctx(c)} />
          <label class="sr" for="lang">Language</label>
          <select id="lang" name="lang">{[['en', 'English'], ['fr', 'Français'], ['es', 'Español']].map(([k, l]) => <option value={k} selected={u.lang === k}>{l}</option>)}</select>
          <button>Save</button></form>
        <p class="muted">The HURIDOCS micro-thesauri come in English, French and Spanish.</p></section>
      <section class="card"><h2>Security</h2>
        <p><a class="btn" href="/account/password">Change password</a> <a class="btn" href="/account/2fa">{u.totp_secret ? 'Turn off two-step sign-in' : 'Turn on two-step sign-in'}</a></p></section>
    </>
  ));
});

account.post('/lang', async (c) => {
  const lang = String((await c.req.formData()).get('lang'));
  if (['en', 'fr', 'es'].includes(lang)) await c.env.DB.prepare('UPDATE users SET lang = ? WHERE username = ?').bind(lang, c.get('user')!.username).run();
  return back(c, '/account');
});

const PwPage = (c: any, error?: string) => page(c, 'Change password', (
  <section class="card narrow">
    <h1>Change your password</h1>
    {c.get('user')!.must_change_pw ? <p>Please choose a new password before you continue.</p> : null}
    {error && <p class="error" role="alert">{error}</p>}
    <form method="post" action="/account/password"><Csrf ctx={ctx(c)} />
      <div class="field"><label for="cur">Current password</label><input id="cur" type="password" name="current" autocomplete="current-password" required /></div>
      <div class="field"><label for="new">New password</label><input id="new" type="password" name="new" minlength={12} autocomplete="new-password" required /><small class="hint">At least 12 characters.</small></div>
      <div class="actions"><button class="primary">Change password</button></div>
    </form>
  </section>
), error ? 400 : 200);

account.get('/password', (c) => PwPage(c));
account.post('/password', async (c) => {
  const u = c.get('user')!; const f = await c.req.formData();
  const row = await c.env.DB.prepare('SELECT pw_hash FROM users WHERE username = ?').bind(u.username).first<{ pw_hash: string }>();
  if (!row || !(await verifyPassword(String(f.get('current') ?? ''), row.pw_hash))) return PwPage(c, 'Your current password is not right.');
  const pw = String(f.get('new') ?? '');
  const prob = passwordProblem(pw); if (prob) return PwPage(c, prob);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET pw_hash = ?, must_change_pw = 0 WHERE username = ?').bind(await hashPassword(pw), u.username),
    // Sign out every other session of this user.
    c.env.DB.prepare('DELETE FROM sessions WHERE username = ? AND token_hash <> ?').bind(u.username, c.get('sessionHash')),
  ]);
  await audit(c.env, u, 'password_change', 'user', u.username);
  return back(c, '/account', 'pw');
});

account.get('/2fa', async (c) => {
  const u = c.get('user')!;
  if (u.totp_secret) return page(c, 'Two-step sign-in', (
    <section class="card narrow"><h1>Turn off two-step sign-in</h1>
      <form method="post" action="/account/2fa/off"><Csrf ctx={ctx(c)} />
        <div class="field"><label for="pw">Your password</label><input id="pw" type="password" name="password" required /></div>
        <div class="actions"><button class="danger">Turn it off</button></div></form></section>));
  const secret = newTotpSecret();
  const uri = `otpauth://totp/OpenEvsys%202026:${encodeURIComponent(u.username)}?secret=${secret}&issuer=OpenEvsys%202026`;
  return page(c, 'Two-step sign-in', (
    <section class="card narrow"><h1>Turn on two-step sign-in</h1>
      <ol>
        <li>Open an authenticator app on your phone (for example Aegis, Google Authenticator or 1Password).</li>
        <li>Add an account by entering this key by hand: <code class="key">{secret.match(/.{1,4}/g)!.join(' ')}</code></li>
        <li>Type the 6-digit code the app shows.</li>
      </ol>
      <details><summary>Setup link for apps that accept one</summary><code class="wrap">{uri}</code></details>
      <form method="post" action="/account/2fa"><Csrf ctx={ctx(c)} /><input type="hidden" name="secret" value={secret} />
        <div class="field"><label for="code">Code from the app</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required /></div>
        <div class="actions"><button class="primary">Turn on</button></div></form></section>
  ));
});
account.post('/2fa', async (c) => {
  const u = c.get('user')!; const f = await c.req.formData();
  const secret = String(f.get('secret') ?? '');
  if (!/^[A-Z2-7]{32}$/.test(secret) || !(await verifyTotp(secret, String(f.get('code') ?? '')))) return page(c, 'Try again', <section class="card narrow"><h1>That code did not work</h1><p><a href="/account/2fa">Start again</a> and check the time on your phone is set automatically.</p></section>, 400);
  await c.env.DB.prepare('UPDATE users SET totp_secret = ? WHERE username = ?').bind(secret, u.username).run();
  await c.env.DB.prepare('UPDATE sessions SET mfa_ok = 1 WHERE token_hash = ?').bind(c.get('sessionHash')).run();
  await audit(c.env, u, 'mfa_on', 'user', u.username);
  return back(c, '/account', 'mfa_on');
});
account.post('/2fa/off', async (c) => {
  const u = c.get('user')!; const f = await c.req.formData();
  const row = await c.env.DB.prepare('SELECT pw_hash FROM users WHERE username = ?').bind(u.username).first<{ pw_hash: string }>();
  if (!row || !(await verifyPassword(String(f.get('password') ?? ''), row.pw_hash))) return page(c, 'Not changed', <section class="card narrow"><h1>Wrong password</h1><p><a href="/account/2fa">Try again</a></p></section>, 400);
  await c.env.DB.prepare('UPDATE users SET totp_secret = NULL WHERE username = ?').bind(u.username).run();
  await audit(c.env, u, 'mfa_off', 'user', u.username);
  return back(c, '/account', 'mfa_off');
});
