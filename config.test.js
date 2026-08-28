import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from './config.js';

const validEnvironment = {
  DATABASE_URL: 'postgresql://messhall:password@localhost:5432/messhall',
  JWT_SECRET: 'a-secure-secret-that-is-at-least-32-characters',
};

test('loads valid configuration and uses the default port', () => {
  assert.deepEqual(loadConfig(validEnvironment), {
    databaseUrl: validEnvironment.DATABASE_URL,
    jwtSecret: validEnvironment.JWT_SECRET,
    port: 3001,
  });
});

test('accepts a valid explicit port', () => {
  assert.equal(loadConfig({ ...validEnvironment, PORT: '8080' }).port, 8080);
});

test('reports missing required variables without exposing their values', () => {
  assert.throws(
    () => loadConfig({}),
    /DATABASE_URL is required\.\n- JWT_SECRET is required\./,
  );
});

test('rejects invalid database URLs, weak secrets, and invalid ports', () => {
  assert.throws(
    () => loadConfig({
      DATABASE_URL: 'mysql://localhost/messhall',
      JWT_SECRET: 'too-short',
      PORT: '70000',
    }),
    /DATABASE_URL must be a PostgreSQL connection URL\.\n- JWT_SECRET must be at least 32 characters long\.\n- PORT must be an integer between 1 and 65535\./,
  );
});
