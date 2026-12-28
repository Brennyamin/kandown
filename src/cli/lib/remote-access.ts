/**
 * @file Board access from other devices, e.g. an iPad (t155)
 * @description The daemon answers only on this computer (127.0.0.1) until the
 * user sets a password in Settings → iPad. Then it listens on the network too,
 * and a device from outside has to enter that password once; a cookie keeps it
 * signed in until the password is changed or the access is switched off.
 *
 * 📖 The page carries the API token, which can start agents. So nothing at all
 * is answered to another device before it is signed in, not even the page.
 * 📖 Requests from this computer (loopback) never need the password, and only
 * they can set or remove it.
 * 📖 Kept in ~/.kandown/remote/, not in the project: `.kandown/` and tasks/ may
 * be committed, and a password hash must not end up in git.
 *
 * @functions
 *  → readRemoteAccess / setRemotePassword / disableRemoteAccess: the stored state
 *  → rememberRemotePort: keeps the address on the iPad valid after a restart
 *  → isLoopback / isLoopbackAddress: does the request come from this computer
 *  → hasRemoteSession: is the device signed in
 *  → tryRemoteLogin: password check with a limit on wrong attempts
 *  → sessionCookie: the cookie that keeps a device signed in
 *  → networkAddresses: this computer's addresses in the network
 *  → loginPage: the page a new device sees
 * @exports RemoteAccess, MIN_PASSWORD_LENGTH, readRemoteAccess, setRemotePassword, disableRemoteAccess, rememberRemotePort, isLoopback, isLoopbackAddress, hasRemoteSession, tryRemoteLogin, resetLoginAttempts, sessionCookie, networkAddresses, loginPage
 */

import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { homedir, networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { atomicWriteFileSync } from './atomic-write';

export interface RemoteAccess {
  salt: string;
  hash: string;
  /** Value of the cookie of signed-in devices; new with every password. */
  session: string;
  port: number | null;
}

export const MIN_PASSWORD_LENGTH = 8;

const projectKey = (kandownDir: string) => createHash('sha256').update(resolve(kandownDir)).digest('hex').slice(0, 16);

function storeDir(): string {
  return process.env.KANDOWN_REMOTE_DIR || join(homedir(), '.kandown', 'remote');
}

const storePath = (kandownDir: string) => join(storeDir(), `${projectKey(kandownDir)}.json`);

export function readRemoteAccess(kandownDir: string): RemoteAccess | null {
  const path = storePath(kandownDir);
  if (!existsSync(path)) return null;
  try {
    const { salt, hash, session, port } = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    if (typeof salt !== 'string' || typeof hash !== 'string' || typeof session !== 'string' || !session) return null;
    return { salt, hash, session, port: typeof port === 'number' ? port : null };
  } catch {
    return null;
  }
}

function write(kandownDir: string, access: RemoteAccess): void {
  mkdirSync(storeDir(), { recursive: true, mode: 0o700 });
  atomicWriteFileSync(storePath(kandownDir), JSON.stringify(access, null, 2));
  chmodSync(storePath(kandownDir), 0o600);
}

export function setRemotePassword(kandownDir: string, password: string, port: number | null): void {
  const salt = randomBytes(16).toString('hex');
  write(kandownDir, {
    salt,
    hash: scryptSync(password, salt, 32).toString('hex'),
    session: randomBytes(32).toString('hex'),
    port,
  });
}

export function disableRemoteAccess(kandownDir: string): void {
  rmSync(storePath(kandownDir), { force: true });
}

export function rememberRemotePort(kandownDir: string, port: number): void {
  const access = readRemoteAccess(kandownDir);
  if (access && access.port !== port) write(kandownDir, { ...access, port });
}

export function isLoopbackAddress(address = ''): boolean {
  return address === '::1' || /^(::ffff:)?127\./.test(address);
}

export const isLoopback = (req: IncomingMessage): boolean => isLoopbackAddress(req.socket.remoteAddress);

/** 📖 Browsers send cookies to every port of a host, so each board gets its own name. */
const cookieName = (kandownDir: string) => `kandown_${projectKey(kandownDir)}`;

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

export function hasRemoteSession(req: IncomingMessage, kandownDir: string, access: RemoteAccess): boolean {
  const name = cookieName(kandownDir);
  return (req.headers.cookie ?? '').split(';').some(part => {
    const eq = part.indexOf('=');
    return eq !== -1 && part.slice(0, eq).trim() === name && sameText(part.slice(eq + 1).trim(), access.session);
  });
}

export function sessionCookie(kandownDir: string, access: RemoteAccess): string {
  return `${cookieName(kandownDir)}=${access.session}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`;
}

/** 📖 Five wrong passwords, then one minute of pause for that device. */
const MAX_WRONG = 5;
const PAUSE_MS = 60_000;
const wrong = new Map<string, { count: number; until: number }>();

export function resetLoginAttempts(): void { wrong.clear(); }

export async function tryRemoteLogin(address: string, password: string, access: RemoteAccess, now = Date.now()): Promise<'ok' | 'wrong' | 'paused'> {
  const entry = wrong.get(address);
  const active = entry && entry.until > now ? entry : { count: 0, until: 0 };
  if (active.count >= MAX_WRONG) return 'paused';
  // 📖 Counted before the slow check, so parallel attempts cannot slip past the limit.
  wrong.set(address, { count: active.count + 1, until: now + PAUSE_MS });
  const candidate = await new Promise<Buffer>((done, fail) => {
    scrypt(password, access.salt, 32, (error, key) => (error ? fail(error) : done(key)));
  });
  if (!sameText(candidate.toString('hex'), access.hash)) return 'wrong';
  wrong.delete(address);
  return 'ok';
}

/** 📖 Wi-Fi and cable first; VPN and virtual interfaces have addresses other devices rarely reach. */
export function networkAddresses(interfaces = networkInterfaces()): string[] {
  const found: { name: string; address: string }[] = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) found.push({ name, address: entry.address });
    }
  }
  const physical = found.filter(({ name }) => /^(en|eth|wl)/.test(name));
  return (physical.length > 0 ? physical : found).map(({ address }) => address);
}

/** 📖 Own small page: the board's bundle (with the token) is not sent before the sign-in. */
export function loginPage(german: boolean, problem?: 'wrong' | 'paused'): string {
  const text = german
    ? { lang: 'de', label: 'Passwort', button: 'Anmelden', wrong: 'Falsches Passwort.', paused: 'Zu viele Versuche. Bitte eine Minute warten.', hint: 'Festgelegt am Computer unter Einstellungen → iPad.' }
    : { lang: 'en', label: 'Password', button: 'Sign in', wrong: 'Wrong password.', paused: 'Too many attempts. Please wait a minute.', hint: 'Set on the computer under Settings → iPad.' };
  return `<!doctype html>
<html lang="${text.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kandown</title><style>
:root{color-scheme:light dark}
body{font:17px -apple-system,system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0}
form{display:grid;gap:12px;width:min(320px,85vw)}
h1{font-size:24px;margin:0}p{margin:0;font-size:14px;opacity:.7}p.problem{color:#d33;opacity:1}
input,button{font:inherit;padding:12px;border-radius:10px;border:1px solid #8888}
button{background:#1f8a4c;color:#fff;border:0}
</style></head><body><form method="post" action="/login">
<h1>Kandown</h1>
${problem ? `<p class="problem" role="alert">${text[problem]}</p>` : ''}
<label for="password">${text.label}</label>
<input id="password" name="password" type="password" autocomplete="current-password" autofocus required>
<button>${text.button}</button>
<p>${text.hint}</p>
</form></body></html>
`;
}
