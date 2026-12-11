import { Hono, Context } from 'hono';
import type { Env, User } from './db';
import type { Ctx } from './ui';

export type Vars = { user: User | null; csrf: string; sessionHash: string | null };
export type AppEnv = { Bindings: Env; Variables: Vars };
export type C = Context<AppEnv>;
export const newApp = () => new Hono<AppEnv>();

// Fixed messages only: never echo text from the URL into the page.
const FLASH: Record<string, string> = {
  saved: 'Saved.', deleted: 'Deleted.', linked: 'Linked.', unlinked: 'Link removed.',
  pw: 'Your password has been changed.', mfa_on: 'Two-step sign-in is now on.', mfa_off: 'Two-step sign-in is now off.',
  uploaded: 'Document uploaded.', user: 'User saved.', access: 'Access updated.', denied: 'You do not have permission for that.',
  imported: 'Import finished.',
};
export const flashOf = (c: C) => FLASH[c.req.query('m') ?? ''] ?? null;

export function ip(c: C): string {
  return c.req.header('cf-connecting-ip') ?? '127.0.0.1';
}

export const ctx = (c: C): Ctx => ({ user: c.get('user'), csrf: c.get('csrf'), path: new URL(c.req.url).pathname, flash: flashOf(c) });
/** Redirect within this site only: anything that is not a plain local path goes to the dashboard. */
export const safePath = (path: string) => (/^\/(?![\/\\])[^\s]*$/.test(path) ? path : '/');
export const back = (c: C, path: string, m = 'saved') => {
  const p = safePath(path);
  return c.redirect(`${p}${p.includes('?') ? '&' : '?'}m=${encodeURIComponent(m)}`);
};
