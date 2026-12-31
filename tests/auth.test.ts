import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PASSWORD, sampleProblem, startApp } from './helpers.ts';

describe('authentication', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  before(async () => (app = await startApp()));
  after(() => app.close());

  const account = {
    email: 'ada@example.com',
    username: 'ada',
    password: PASSWORD,
    displayName: 'Ada',
  };

  it('registers without exposing the password hash', async () => {
    const { status, data } = await app.api('POST', '/api/v1/auth/register', account);
    assert.equal(status, 201);
    assert.equal(data.user.role, 'user');
    assert.ok(!JSON.stringify(data).toLowerCase().includes('password'));
  });

  it('rejects duplicates regardless of letter case', async () => {
    const { status } = await app.api('POST', '/api/v1/auth/register', {
      ...account,
      email: 'ADA@example.com',
      username: 'other',
    });
    assert.equal(status, 409);
  });

  it('handles two simultaneous registrations of one username', async () => {
    const input = { ...account, email: 'race@example.com', username: 'race' };
    const results = await Promise.all([
      app.api('POST', '/api/v1/auth/register', input),
      app.api('POST', '/api/v1/auth/register', input),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  });

  it('cannot self-assign the admin role', async () => {
    const { status, data } = await app.api('POST', '/api/v1/auth/register', {
      ...account,
      email: 'eve@example.com',
      username: 'eve',
      role: 'admin',
    });
    assert.equal(status, 400);
    assert.equal(data.error.fields.role, 'unknown field');
  });

  it('gives the same error for unknown email and wrong password', async () => {
    const wrong = await app.api('POST', '/api/v1/auth/login', {
      email: account.email,
      password: 'not-the-password',
    });
    const unknown = await app.api('POST', '/api/v1/auth/login', {
      email: 'nobody@example.com',
      password: 'not-the-password',
    });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.data, unknown.data);
  });

  it('logs in, then revokes the token on logout', async () => {
    const login = await app.api('POST', '/api/v1/auth/login', {
      email: account.email,
      password: PASSWORD,
    });
    const { token } = login.data;
    assert.equal((await app.api('GET', '/api/v1/me', undefined, token)).status, 200);
    assert.equal((await app.api('POST', '/api/v1/auth/logout', undefined, token)).status, 204);
    assert.equal((await app.api('GET', '/api/v1/me', undefined, token)).status, 401);
  });

  it('rejects missing, forged and expired tokens', async () => {
    assert.equal((await app.api('POST', '/api/v1/problems', sampleProblem)).status, 401);
    assert.equal((await app.api('GET', '/api/v1/me', undefined, 'forged')).status, 401);
    const token = await app.register('expiring');
    app.db.prepare('UPDATE sessions SET expires_at = ?').run('2000-01-01T00:00:00.000Z');
    assert.equal((await app.api('GET', '/api/v1/me', undefined, token)).status, 401);
  });
});

describe('rate limiting', () => {
  it('throttles repeated login attempts', async () => {
    const app = await startApp({ AUTH_RATE_LIMIT: '2' });
    const attempt = () =>
      app.api('POST', '/api/v1/auth/login', { email: 'a@b.co', password: 'wrong-password' });
    assert.equal((await attempt()).status, 401);
    assert.equal((await attempt()).status, 401);
    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    await app.close();
  });
});
