import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { issue } from './approvals.js';

const db = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost'].includes(db.hostname) || !db.pathname.startsWith('/qa')) {
  throw Error('Use a dedicated, empty local database with name starting qa, after migrations.');
}
const entries = ['North','South'].map(name => [name, issue(name, 'owner@example.test')]);
const env = { ...process.env, JWT_SECRET: randomBytes(32).toString('hex'),
  ORG_APPROVALS: entries.map(([,v]) => v.id).join(','), CORS_ORIGINS:'http://localhost:5173',
  PORT:'32188', TEST_API_URL:'http://localhost:32188' };
const api = spawn(process.execPath, ['index.js'], { env, stdio: ['ignore','pipe','inherit'] });
try {
  await Promise.race([once(api.stdout,'data'), once(api,'exit').then(()=>{throw Error('API exited');})]);
  const test = spawn(process.execPath, ['organizations.integration.mjs'], {
    env: { ...env, TEST_OWNER_KEYS:JSON.stringify(Object.fromEntries(entries.map(([k,v])=>[k,v.key]))) },
    stdio:'inherit',
  });
  const [code] = await once(test,'exit');
  if (code !== 0) throw Error('Integration test failed');
} finally { api.kill(); }
