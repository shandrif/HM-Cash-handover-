// Password hashing (PBKDF2-SHA256), generated passwords and opaque session tokens.

const ITERATIONS = 100_000; // Workers' WebCrypto caps PBKDF2 at 100k
const enc = new TextEncoder();

const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: BufferSource, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, iter, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2") return false;
  const actual = new Uint8Array(await pbkdf2(password, unb64(salt), Number(iter)));
  const expected = unb64(hash);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

// A hash of a random password, so unknown usernames cost the same time as wrong passwords.
let dummy: Promise<string> | null = null;
export const dummyHash = () => (dummy ??= hashPassword(generatePassword()));

/** 14 random characters, no look-alikes (0/O, 1/l/I), grouped for reading aloud: k7mq-x3vt-9rwp-cd */
export function generatePassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  let chars = "";
  while (chars.length < 14) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < 248 && chars.length < 14) chars += alphabet[b % 31]; // 248 = 8·31: reject the rest to avoid bias
    }
  }
  return chars.match(/.{1,4}/g)!.join("-");
}

export function passwordProblem(password: string, username: string): string | null {
  if (password.length < 10) return "Use at least 10 characters";
  if (password.length > 128) return "Use at most 128 characters";
  if (password.toLowerCase().includes(username.toLowerCase())) return "Don't include the username";
  if (new Set(password).size < 5) return "Use more varied characters";
  return null;
}

export function newToken() {
  return b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);
}

export async function tokenHash(token: string) {
  return b64(await crypto.subtle.digest("SHA-256", enc.encode(token)));
}
