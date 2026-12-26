// Issue a customer key:  npm run issue-key -- "Acme Inc" 1000
// Prints the key once. Only its hash is stored, so it cannot be shown again.
import { spawnSync } from 'node:child_process';
import { createHash, randomInt } from 'node:crypto';

const [label, limitRaw] = process.argv.slice(2);
const limit = Number(limitRaw);
if (!label || !Number.isInteger(limit) || limit < 1) {
  console.error('Usage: npm run issue-key -- "<customer>" <searches per month>');
  process.exit(1);
}
const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const key = 'csec_' + Array.from({ length: 32 }, () => chars[randomInt(chars.length)]).join('');
const hash = createHash('sha256').update(key).digest('hex');
const sql = `INSERT INTO keys (key_hash, label, monthly_limit) VALUES ('${hash}', '${label.replaceAll("'", "''")}', ${limit})`;
const run = spawnSync('npx', ['wrangler', 'd1', 'execute', 'csecompat-keys', '--remote', '--yes', '--command', sql], {
  stdio: ['ignore', 'ignore', 'inherit'],
});
if (run.status !== 0) process.exit(run.status ?? 1);
console.log(`Key for ${label}, ${limit} searches per month:\n${key}`);
