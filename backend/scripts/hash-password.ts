/** Prints the value for ADMIN_PASSWORD_HASH: `npm run admin:hash-password`. */
import { createInterface } from 'node:readline/promises';
import { hashPassword } from '../src/modules/auth/password.js';

const rl = createInterface({ input: process.stdin, output: process.stderr });
const password = await rl.question('Admin password (at least 12 characters): ');
rl.close();
if (password.length < 12) {
  console.error('Too short.');
  process.exit(1);
}
// Single quotes: the hash contains $ characters.
console.log(`ADMIN_PASSWORD_HASH='${await hashPassword(password)}'`);
