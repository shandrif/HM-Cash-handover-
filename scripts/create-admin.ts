// First admin login, made from the command line so no credentials live in the code.
//   node --experimental-strip-types scripts/create-admin.ts <username> "<Full name>" > .admin.sql
//   npx wrangler d1 execute hm-cash-handover --remote --file .admin.sql && rm .admin.sql
// The one-time password is printed to the terminal (stderr) and must be changed at first sign-in.
import { generatePassword, hashPassword } from "../worker/auth.ts";

const [username, name] = process.argv.slice(2);
if (!username || !/^[a-z0-9._-]{3,40}$/.test(username) || !name) {
  console.error('Usage: create-admin.ts <username> "<Full name>"   (username: 3–40 of a-z 0-9 . _ -)');
  process.exit(1);
}
const password = generatePassword();
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
console.log(
  `INSERT INTO users (username, name, role, password_hash, must_change, created_at) VALUES (${q(username)}, ${q(name)}, 'admin', ${q(await hashPassword(password))}, 1, ${Date.now()})\n` +
  `ON CONFLICT (username) DO UPDATE SET password_hash = excluded.password_hash, must_change = 1, active = 1, role = 'admin';`,
);
console.error(`\n  Admin login\n  username: ${username}\n  one-time password: ${password}\n`);
