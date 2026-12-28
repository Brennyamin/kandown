/**
 * @file Tests: board on the iPad (t155)
 * @description Access from another device: nothing without the password, one
 * sign-in per device, changes only from this computer, switching without a
 * restart. "Another device" is this computer over its own network address,
 * which the daemon treats like any other. Plus the drawing from iCloud Downloads.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sha256Fallback, sha256Hex } from '../../../lib/sha256';
import { storeLatestFromIpad } from '../attachments-server';
import { networkAddresses, readRemoteAccess, rememberRemotePort, resetLoginAttempts, setRemotePassword, tryRemoteLogin } from '../remote-access';
import { listenOnAvailablePort, setActiveToken } from '../server';

const lan = networkAddresses()[0];
const TOKEN = 'a'.repeat(64);
/** 📖 Only the board's page has it, whether dist/ is built or not. */
const BOARD = 'window.__KANDOWN_ROOT__ = ';
const PASSWORD = 'streng geheim';
let root: string;
let kandownDir: string;
/** 📖 Own port per test: fetch would reuse connections to the closed daemon of the test before. */
let nextPort = 2090;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kandown-remote-'));
  kandownDir = join(root, 'project', '.kandown');
  mkdirSync(kandownDir, { recursive: true });
  mkdirSync(join(root, 'project', 'tasks', 'attachments'), { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: { columns: ['Todo', 'Done'] } }));
  writeFileSync(join(kandownDir, 'kandown.html'), '<html><head></head><body></body></html>');
  process.env.KANDOWN_REMOTE_DIR = join(root, 'remote');
  setActiveToken(TOKEN);
  resetLoginAttempts();
});

afterEach(() => {
  setActiveToken(null);
  delete process.env.KANDOWN_REMOTE_DIR;
  rmSync(root, { recursive: true, force: true });
});

const login = (base: string, password: string) => fetch(`${base}/login`, {
  method: 'POST', redirect: 'manual', body: new URLSearchParams({ password }),
});

describe.skipIf(!lan)('board from another device', () => {
  async function withDaemon(run: (local: string, remote: string) => Promise<void>): Promise<void> {
    const { server, port } = await listenOnAvailablePort(kandownDir, nextPort++);
    try {
      await run(`http://127.0.0.1:${port}`, `http://${lan}:${port}`);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  }
  const change = (base: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/remote-access`, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'X-Kandown-Token': TOKEN, ...headers } });
  const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 40; i++) { if (await check()) return; await new Promise(done => setTimeout(done, 25)); }
    throw new Error('state not reached');
  };
  const reachable = (url: string) => fetch(url).then(() => true, () => false);

  it('is off until a password is set, then on without a restart, and off again', async () => {
    await withDaemon(async (local, remote) => {
      expect(await reachable(remote)).toBe(false);
      expect((await change(local, 'PUT', { password: 'kurz' })).status).toBe(400);
      expect((await change(local, 'PUT', { password: PASSWORD })).status).toBe(200);
      await until(() => reachable(remote));
      expect((await fetch(local)).status).toBe(200);
      expect(await (await change(local, 'GET')).json()).toMatchObject({ enabled: true, addresses: expect.arrayContaining([remote]) });
      expect((await change(local, 'DELETE')).status).toBe(200);
      await until(async () => !(await reachable(remote)));
      expect((await fetch(local)).status).toBe(200);
    });
  });

  it('gives a device that is not signed in only the sign-in page', async () => {
    setRemotePassword(kandownDir, PASSWORD, null);
    await withDaemon(async (_local, remote) => {
      const page = await (await fetch(remote, { headers: { 'Accept-Language': 'de-DE' } })).text();
      expect(page.includes('Passwort')).toBe(true);
      expect(page.includes(TOKEN)).toBe(false);
      expect(page.includes(BOARD)).toBe(false);
      for (const path of ['/api/daemon', '/api/tasks', `/api/tasks?token=${TOKEN}`]) {
        expect((await fetch(`${remote}${path}`)).status).toBe(401);
      }
      const wrong = await login(remote, 'falsch falsch');
      expect(wrong.status).toBe(401);
      expect(wrong.headers.get('set-cookie')).toBeNull();
    });
  });

  it('signs in once, may use the board but not change the password', async () => {
    setRemotePassword(kandownDir, PASSWORD, null);
    await withDaemon(async (local, remote) => {
      const response = await login(remote, PASSWORD);
      expect(response.status).toBe(303);
      const set = response.headers.get('set-cookie')!;
      expect(set).toMatch(/HttpOnly/);
      const headers = { Cookie: set.split(';')[0]! };
      const page = await (await fetch(remote, { headers })).text();
      expect(page.includes(BOARD)).toBe(true);
      expect(page.includes(TOKEN)).toBe(true);
      expect(page.includes('window.__KANDOWN_REMOTE__ = true')).toBe(true);
      expect((await (await fetch(local)).text()).includes('window.__KANDOWN_REMOTE__ = true')).toBe(false);
      expect((await fetch(`${remote}/api/tasks`, { headers })).status).toBe(401);
      expect((await fetch(`${remote}/api/tasks`, { headers: { ...headers, 'X-Kandown-Token': TOKEN } })).status).toBe(200);
      expect((await change(remote, 'DELETE', undefined, headers)).status).toBe(403);

      await change(local, 'PUT', { password: 'ein neues Passwort' });
      // 📖 The daemon cuts the open connections of the device; the next request is a new one.
      let after = '';
      await until(async () => { after = await fetch(remote, { headers }).then(r => r.text()).catch(() => ''); return after !== ''; });
      expect(after.includes('name="password"')).toBe(true);
      expect(after.includes(BOARD)).toBe(false);
    });
  });

  it('serves an attachment as a download on request', async () => {
    writeFileSync(join(root, 'project', 'tasks', 'attachments', 'bild.png'), 'x');
    await withDaemon(async local => {
      const get = (query: string) => fetch(`${local}/api/attachments/bild.png?token=${TOKEN}${query}`).then(r => r.headers.get('content-disposition'));
      expect(await get('')).toMatch(/^inline/);
      expect(await get('&download=1')).toMatch(/^attachment/);
    });
  });
});

describe('password store', () => {
  it('keeps no password, is readable only by the user, and lies outside the project', () => {
    setRemotePassword(kandownDir, PASSWORD, 2050);
    const [name] = readdirSync(join(root, 'remote'));
    const file = join(root, 'remote', name!);
    expect(readFileSync(file, 'utf8')).not.toContain(PASSWORD);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    rememberRemotePort(kandownDir, 2051);
    expect(readRemoteAccess(kandownDir)?.port).toBe(2051);
  });

  it('pauses a device after five wrong passwords for a minute', async () => {
    setRemotePassword(kandownDir, PASSWORD, null);
    const access = readRemoteAccess(kandownDir)!;
    for (let i = 0; i < 5; i++) expect(await tryRemoteLogin('10.0.0.5', 'falsch', access, 1000)).toBe('wrong');
    expect(await tryRemoteLogin('10.0.0.5', PASSWORD, access, 1000)).toBe('paused');
    expect(await tryRemoteLogin('10.0.0.6', PASSWORD, access, 1000)).toBe('ok');
    expect(await tryRemoteLogin('10.0.0.5', PASSWORD, access, 62_000)).toBe('ok');
  });
});

describe('+ Latest from iPad', () => {
  const setup = () => {
    const dir = join(root, 'icloud');
    mkdirSync(dir);
    const tasks = join(root, 'project', 'tasks');
    writeFileSync(join(tasks, 'attachments', 'bild.png'), 'original');
    return { dir, tasks, take: () => storeLatestFromIpad(tasks, { dir, waitMs: 0 }) };
  };

  it('keeps the original and numbers the drawings', async () => {
    const { dir, tasks, take } = setup();
    writeFileSync(join(dir, 'bild.png'), 'original');
    expect(await take()).toEqual({ ok: false, reason: 'unchanged' });
    writeFileSync(join(dir, 'bild.png'), 'drawing 1');
    expect(await take()).toEqual({ ok: true, path: 'attachments/bild-skizze.png', source: 'bild.png' });
    expect(await take()).toEqual({ ok: false, reason: 'unchanged' });
    rmSync(join(dir, 'bild.png'));
    writeFileSync(join(dir, 'bild 2.png'), 'drawing two');
    expect(await take()).toMatchObject({ path: 'attachments/bild-skizze-2.png' });
    rmSync(join(dir, 'bild 2.png'));
    writeFileSync(join(dir, 'bild-skizze.png'), 'drawing on the drawing');
    expect(await take()).toMatchObject({ path: 'attachments/bild-skizze-3.png' });
    expect(readFileSync(join(tasks, 'attachments', 'bild.png'), 'utf8')).toBe('original');
  });

  it('waits for the sync, ignores old files, and keeps other names', async () => {
    const { dir, tasks, take } = setup();
    writeFileSync(join(dir, 'alt.pdf'), 'old');
    const old = new Date(Date.now() - 2 * 3600_000);
    utimesSync(join(dir, 'alt.pdf'), old, old);
    expect(await take()).toEqual({ ok: false, reason: 'nothing-new' });
    const waiting = storeLatestFromIpad(tasks, { dir, waitMs: 3000, stepMs: 50 });
    setTimeout(() => writeFileSync(join(dir, 'foto.png'), 'new'), 200);
    expect(await waiting).toMatchObject({ path: 'attachments/foto.png' });
    expect(await storeLatestFromIpad(tasks, { dir: join(root, 'missing'), waitMs: 0 })).toEqual({ ok: false, reason: 'no-folder' });
  });
});

describe('SHA-256 without https', () => {
  it('equals the hash of the system', async () => {
    for (const text of ['', 'abc', 'ä€'.repeat(30), ...[55, 56, 63, 64, 65, 5000].map(n => 'x'.repeat(n))]) {
      const expected = createHash('sha256').update(text).digest('hex');
      expect(sha256Fallback(new TextEncoder().encode(text))).toBe(expected);
      expect(await sha256Hex(text)).toBe(expected);
    }
  });
});
