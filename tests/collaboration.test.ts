import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { PASSWORD, sampleProblem, startApp } from './helpers.ts';

type App = Awaited<ReturnType<typeof startApp>>;

describe('collaboration', () => {
  let app: App;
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

  const solution = {
    summary: 'An SMS alert prototype for farmers',
    repositoryUrl: 'https://github.com/example/alerts',
  };
  const inbox = async (token: string) =>
    (await app.api('GET', '/api/v1/me/notifications', undefined, token)).data;

  it('accepts solutions with web links only', async () => {
    for (const repositoryUrl of ['javascript:alert(1)', 'data:text/html,x', 'not a url']) {
      const bad = await app.api(
        'POST',
        `${base}/solutions`,
        { ...solution, repositoryUrl },
        helper,
      );
      assert.equal(bad.status, 400, repositoryUrl);
    }
    const added = await app.api('POST', `${base}/solutions`, solution, helper);
    assert.equal(added.status, 201);
    assert.equal((await app.api('GET', `${base}/solutions`)).data.total, 1);
    const path = `/api/v1/solutions/${added.data.id}`;
    assert.equal((await app.api('DELETE', path, undefined, owner)).status, 403);
    assert.equal((await app.api('DELETE', path, undefined, helper)).status, 204);
  });

  it('lets people join a team once and leave', async () => {
    await app.api('PATCH', '/api/v1/me', { skills: ['TypeScript'] }, helper);
    await app.api('PUT', `${base}/collaborators`, { message: 'I can help' }, helper);
    await app.api('PUT', `${base}/collaborators`, { message: 'I can help with SMS' }, helper);
    const { data } = await app.api('GET', `${base}/collaborators`);
    assert.equal(data.total, 1);
    assert.equal(data.items[0].message, 'I can help with SMS');
    assert.deepEqual(data.items[0].skills, ['typescript']);
    const viewer = await app.api('GET', `${base}/me`, undefined, helper);
    assert.deepEqual(viewer.data, { myVote: 0, bookmarked: false, collaborating: true });
    await app.api('DELETE', `${base}/collaborators`, undefined, helper);
    assert.equal((await app.api('GET', `${base}/collaborators`)).data.total, 0);
  });

  it('joins without a request body', async () => {
    assert.equal((await app.api('PUT', `${base}/collaborators`, undefined, helper)).status, 204);
    await app.api('DELETE', `${base}/collaborators`, undefined, helper);
  });

  it('notifies the right people, never yourself', async () => {
    assert.deepEqual((await inbox(owner)).items.map((n: { type: string }) => n.type).sort(), [
      'collaborator',
      'solution',
    ]);
    await app.api('PUT', `${base}/bookmark`, undefined, helper);
    await app.api('PATCH', base, { status: 'solved' }, owner);
    await app.api('PATCH', base, { status: 'solved' }, owner);
    const mine = await inbox(helper);
    assert.equal(mine.unread, 1);
    assert.equal(mine.items[0].type, 'status');
    assert.equal((await inbox(owner)).total, 2);
    await app.api('POST', '/api/v1/me/notifications/read', undefined, helper);
    assert.equal((await inbox(helper)).unread, 0);
  });

  it('lets only the author edit a comment', async () => {
    const made = await app.api('POST', `${base}/comments`, { body: 'Frist' }, helper);
    const path = `/api/v1/comments/${made.data.id}`;
    assert.equal((await app.api('PATCH', path, { body: 'Hacked' }, owner)).status, 403);
    const edited = await app.api('PATCH', path, { body: 'First' }, helper);
    assert.equal(edited.data.body, 'First');
  });

  it('lists popular tags', async () => {
    const { data } = await app.api('GET', '/api/v1/tags');
    assert.deepEqual(data.items, [
      { tag: 'farming', count: 1 },
      { tag: 'sms', count: 1 },
    ]);
  });
});

describe('account management', () => {
  let app: App;
  before(async () => (app = await startApp()));
  after(() => app.close());

  const login = (name: string, password: string) =>
    app.api('POST', '/api/v1/auth/login', { email: `${name}@example.com`, password });

  it('changes the password and signs out other sessions', async () => {
    const first = await app.register('changer');
    const second = (await login('changer', PASSWORD)).data.token;
    const next = 'a-brand-new-password';
    const wrong = await app.api(
      'PUT',
      '/api/v1/me/password',
      { currentPassword: 'wrong-password', newPassword: next },
      first,
    );
    assert.equal(wrong.status, 400);
    const done = await app.api(
      'PUT',
      '/api/v1/me/password',
      { currentPassword: PASSWORD, newPassword: next },
      first,
    );
    assert.equal(done.status, 204);
    assert.equal((await app.api('GET', '/api/v1/me', undefined, first)).status, 200);
    assert.equal((await app.api('GET', '/api/v1/me', undefined, second)).status, 401);
    assert.equal((await login('changer', PASSWORD)).status, 401);
    assert.equal((await login('changer', next)).status, 200);
  });

  it('resets a password from the server and ends all sessions', async () => {
    const token = await app.register('forgetful');
    const temporary = await app.services.users.resetPassword('FORGETFUL@example.com');
    assert.ok(temporary);
    assert.equal((await app.api('GET', '/api/v1/me', undefined, token)).status, 401);
    assert.equal((await login('forgetful', temporary)).status, 200);
    assert.equal(await app.services.users.resetPassword('nobody@example.com'), undefined);
  });

  it('deletes an account and its content only with the password', async () => {
    const token = await app.register('leaver');
    await app.api('POST', '/api/v1/problems', sampleProblem, token);
    const remove = (password: string) => app.api('DELETE', '/api/v1/me', { password }, token);
    assert.equal((await remove('wrong-password')).status, 400);
    assert.equal((await remove(PASSWORD)).status, 204);
    assert.equal((await app.api('GET', '/api/v1/me', undefined, token)).status, 401);
    assert.equal((await app.api('GET', '/api/v1/users/leaver')).status, 404);
    assert.equal((await app.api('GET', '/api/v1/problems')).data.total, 0);
  });
});
