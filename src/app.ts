/**
 * Shared plumbing for every part of the app.
 *
 * OpenEvsys 2026 is built with Hono, a small web framework that runs on Cloudflare Workers.
 * Each section of the app (events, persons, documents...) is its own Hono "sub-app" made with
 * `newApp()`, and `src/index.tsx` mounts them all under one router.
 *
 * This file holds the types every route shares (`C`, the request context) and three small
 * helpers used after a form is saved: `flashOf` (the one-line confirmation message), `ip`
 * (the visitor's address, for rate limiting and the audit log) and `back` (redirect safely).
 */

import { Hono, Context } from 'hono';
import type { Env, User } from './db';
import type { Ctx } from './ui';

/**
 * Values the middleware in `index.tsx` attaches to each request: the signed-in user (or null), the
 * per-session CSRF token, and the hash of the session token.
 */
export type Vars = { user: User | null; csrf: string; sessionHash: string | null };
export type AppEnv = { Bindings: Env; Variables: Vars };
/**
 * The request context every route handler receives. `c.env` holds the database and file storage,
 * `c.get('user')` the signed-in user.
 */
export type C = Context<AppEnv>;
/**
 * Creates a sub-app with the shared types, so every section of the app is typed the same way.
 */
export const newApp = () => new Hono<AppEnv>();

// Fixed messages only: never echo text from the URL into the page.
const FLASH: Record<string, string> = {
  saved: 'Saved.',
  deleted: 'Deleted.',
  linked: 'Linked.',
  unlinked: 'Link removed.',
  pw: 'Your password has been changed.',
  mfa_on: 'Two-step sign-in is now on.',
  mfa_off: 'Two-step sign-in is now off.',
  uploaded: 'Document uploaded.',
  user: 'User saved.',
  access: 'Access updated.',
  denied: 'You do not have permission for that.',
  imported: 'Import finished.',
};
/**
 * The confirmation message to show at the top of a page, picked by the `?m=` key in the address.
 * Unknown keys show nothing.
 */
export const flashOf = (c: C) => FLASH[c.req.query('m') ?? ''] ?? null;

/**
 * The visitor's IP address as reported by Cloudflare. Used for sign-in rate limits and the audit
 * log; falls back to localhost in local development.
 */
export function ip(c: C): string {
  return c.req.header('cf-connecting-ip') ?? '127.0.0.1';
}

/**
 * What the page layout needs to know about the current request (see `Layout` in `ui.tsx`).
 */
export const ctx = (c: C): Ctx => ({
  user: c.get('user'),
  csrf: c.get('csrf'),
  path: new URL(c.req.url).pathname,
  flash: flashOf(c),
});
/** Redirect within this site only: anything that is not a plain local path goes to the dashboard. */
// The pattern accepts "/events/EV-1?x=1" but refuses "//evil.com", "/\\evil.com" and
// "https://...", which browsers would treat as another site (an "open redirect").
export const safePath = (path: string) => (/^\/(?![\/\\])[^\s]*$/.test(path) ? path : '/');
/**
 * After a form is saved, send the user back to `path` with a confirmation message key.
 */
export const back = (c: C, path: string, m = 'saved') => {
  const p = safePath(path);
  return c.redirect(`${p}${p.includes('?') ? '&' : '?'}m=${encodeURIComponent(m)}`);
};
