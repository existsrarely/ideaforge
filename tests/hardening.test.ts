import assert from 'node:assert/strict';
import { request } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { PASSWORD, sampleProblem, startApp } from './helpers.ts';

describe('hardening', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let owner: string;
  let helper: string;
  let base: string;
  before(async () => {
    app = await startApp();
    owner = await app.register('owner');
    helper = await app.register('helper');
    const { data } = await app.api('POST', '/api/v1/problems', sampleProblem, owner);
    base = `/api/v1/problems/${data.id}`;
  });
  after(() => app.close());

  it('accepts real developer skill names', async () => {
    const skills = ['C++', 'C#', 'Node.js', '.NET'];
    const { status, data } = await app.api('PATCH', '/api/v1/me', { skills }, helper);
    assert.equal(status, 200);
    assert.deepEqual(data.skills, ['c++', 'c#', 'node.js', '.net']);
    const bad = await app.api('PATCH', '/api/v1/me', { skills: ['a,b'] }, helper);
    assert.equal(bad.status, 400);
  });

  it('rejects links that hide a username or password', async () => {
    const solution = {
      summary: 'A prototype for alerts',
      repositoryUrl: 'https://github.com@evil.example/x',
    };
    assert.equal((await app.api('POST', `${base}/solutions`, solution, helper)).status, 400);
  });

  it('does not repeat a team notification when someone rejoins', async () => {
    for (let i = 0; i < 3; i++) {
      await app.api('PUT', `${base}/collaborators`, {}, helper);
      await app.api('DELETE', `${base}/collaborators`, undefined, helper);
    }
    const { data } = await app.api('GET', '/api/v1/me/notifications', undefined, owner);
    assert.equal(data.total, 1);
  });

  it('lets only admins remove a team-up message', async () => {
    await app.api('PUT', `${base}/collaborators`, { message: 'spam' }, helper);
    const path = `${base}/collaborators/helper`;
    assert.equal((await app.api('DELETE', path, undefined, owner)).status, 403);
    const admin = await app.register('boss');
    app.services.users.promoteToAdmin('boss@example.com');
    assert.equal((await app.api('DELETE', path, undefined, admin)).status, 204);
    assert.equal((await app.api('DELETE', path, undefined, admin)).status, 404);
  });

  it('refuses a request whose session ends while the body is still arriving', async () => {
    const token = await app.register('slow');
    const payload = JSON.stringify(sampleProblem);
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const outgoing = request(`${app.base}/api/v1/problems`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      });
      outgoing.on('response', (response) => resolve(response.resume().statusCode));
      outgoing.on('error', reject);
      outgoing.write(payload.slice(0, 10));
      setTimeout(async () => {
        await app.api('DELETE', '/api/v1/me', { password: PASSWORD }, token);
        outgoing.end(payload.slice(10));
      }, 100);
    });
    assert.equal(status, 401);
  });

  it('does not sign in with a password that changed during the check', async () => {
    const token = await app.register('racer');
    const login = app.services.users.login('racer@example.com', PASSWORD);
    app.db.exec("UPDATE users SET password_hash = 'changed' WHERE username = 'racer'");
    await assert.rejects(login, /Invalid email or password/);
    assert.ok(token);
  });
});
