/**
 * @file SHA-256 in the browser, also without https
 * @description `crypto.subtle` exists only on https and localhost. On an iPad
 * the board is opened as http://<address of the computer> (t155), where it is
 * missing: the file watcher and the extension fingerprints failed there. Then
 * the same hash is calculated here.
 *
 * @functions
 *  → sha256Hex: hash of a text or bytes as hex, by the browser if it can
 *  → sha256Fallback: the own calculation (exported for the tests)
 * @exports sha256Hex, sha256Fallback
 */

const primes: number[] = [];
for (let n = 2; primes.length < 64; n++) {
  if (primes.every(p => n % p !== 0)) primes.push(n);
}
/** 📖 First 32 bits of the fractional part, as the standard defines its constants. */
const fraction = (value: number) => ((value - Math.floor(value)) * 0x100000000) | 0;
const START = primes.slice(0, 8).map(p => fraction(Math.sqrt(p)));
const ROUND = primes.map(p => fraction(Math.cbrt(p)));

const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const rotate = (x: number, n: number) => (x >>> n) | (x << (32 - n));

export function sha256Fallback(data: Uint8Array): string {
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(data.length / 0x20000000));
  view.setUint32(padded.length - 4, (data.length << 3) >>> 0);

  const state = [...START];
  const w = new Int32Array(64);
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3);
      const s1 = rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = state as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const s1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const t1 = (h + s1 + ((e & f) ^ (~e & g)) + ROUND[i]! + w[i]!) | 0;
      const s0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => { state[i] = (state[i]! + value) | 0; });
  }
  const out = new DataView(new ArrayBuffer(32));
  state.forEach((value, i) => out.setInt32(i * 4, value));
  return toHex(new Uint8Array(out.buffer));
}

export async function sha256Hex(content: string): Promise<string> {
  const data = new TextEncoder().encode(content);
  if (!globalThis.crypto?.subtle) return sha256Fallback(data);
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}
