import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { sampleProblem, startApp } from './helpers.ts';

type App = Awaited<ReturnType<typeof startApp>>;

describe('problem board API', () => {
  let app: App;
  let alice: string;
  let bob: string;
  let admin: string;
  let problemId: number;
  const path = () => `/api/v1/problems/${problemId}`;

  before(async () => {
    app = await startApp({ CORS_ORIGINS: 'http://localhost:5173' });
    alice = await app.register('alice');
    bob = await app.register('bob');
    admin = await app.register('admin');
    assert.equal(app.services.users.promoteToAdmin('admin@example.com'), true);
  });
  after(() => app.close());

  it('creates and reads a problem', async () => {
    const created = await app.api('POST', '/api/v1/problems', sampleProblem, alice);
    assert.equal(created.status, 201);
    problemId = created.data.id;
    const { data } = await app.api('GET', path());
    assert.equal(data.author, 'alice');
    assert.equal(data.status, 'open');
    assert.deepEqual(data.tags, ['farming', 'sms']);
    assert.ok(data.createdAt && data.updatedAt);
  });

  it('validates input', async () => {
    const { status, data } = await app.api('POST', '/api/v1/problems', { title: 'x' }, alice);
    assert.equal(status, 400);
    assert.ok(data.error.fields.title && data.error.fields.description);
  });

  it('lets only the author or an admin edit', async () => {
    const change = { status: 'in_progress' };
    assert.equal((await app.api('PATCH', path(), change, bob)).status, 403);
    assert.equal((await app.api('DELETE', path(), undefined, bob)).status, 403);
    const own = await app.api('PATCH', path(), change, alice);
    assert.equal(own.data.status, 'in_progress');
    assert.equal(own.data.title, sampleProblem.title);
    assert.equal((await app.api('PATCH', path(), { status: 'solved' }, admin)).status, 200);
  });

  it('counts one vote per user and allows changing it', async () => {
    await app.api('PUT', `${path()}/vote`, { value: 1 }, bob);
    const again = await app.api('PUT', `${path()}/vote`, { value: 1 }, bob);
    assert.deepEqual(again.data, { score: 1, myVote: 1 });
    const down = await app.api('PUT', `${path()}/vote`, { value: -1 }, bob);
    assert.deepEqual(down.data, { score: -1, myVote: -1 });
    const removed = await app.api('DELETE', `${path()}/vote`, undefined, bob);
    assert.deepEqual(removed.data, { score: 0, myVote: 0 });
  });

  it('handles comments and their permissions', async () => {
    const added = await app.api('POST', `${path()}/comments`, { body: 'Try SMS alerts' }, bob);
    assert.equal(added.status, 201);
    const listed = await app.api('GET', `${path()}/comments`);
    assert.equal(listed.data.total, 1);
    const comment = `/api/v1/comments/${added.data.id}`;
    assert.equal((await app.api('DELETE', comment, undefined, alice)).status, 403);
    assert.equal((await app.api('DELETE', comment, undefined, bob)).status, 204);
    assert.equal((await app.api('DELETE', comment, undefined, bob)).status, 404);
  });

  it('keeps bookmarks private to each user', async () => {
    await app.api('PUT', `${path()}/bookmark`, undefined, bob);
    assert.equal((await app.api('PUT', `${path()}/bookmark`, undefined, bob)).status, 204);
    const mine = await app.api('GET', '/api/v1/me/bookmarks', undefined, bob);
    assert.equal(mine.data.total, 1);
    const theirs = await app.api('GET', '/api/v1/me/bookmarks', undefined, alice);
    assert.equal(theirs.data.total, 0);
    await app.api('DELETE', `${path()}/bookmark`, undefined, bob);
    const emptied = await app.api('GET', '/api/v1/me/bookmarks', undefined, bob);
    assert.deepEqual(emptied.data.items, []);
  });

  it('shows public profiles without private data', async () => {
    await app.api('PATCH', '/api/v1/me', { bio: 'I grow rice' }, alice);
    const { data } = await app.api('GET', '/api/v1/users/ALICE');
    assert.equal(data.bio, 'I grow rice');
    assert.deepEqual(Object.keys(data).sort(), [
      'bio',
      'createdAt',
      'displayName',
      'skills',
      'username',
      'websiteUrl',
    ]);
    const posted = await app.api('GET', '/api/v1/users/alice/problems');
    assert.equal(posted.data.total, 1);
    assert.equal((await app.api('GET', '/api/v1/users/nobody')).status, 404);
  });

  it('lets users report and only admins moderate', async () => {
    const report = { reason: 'This looks like spam' };
    const filed = await app.api('POST', `${path()}/reports`, report, bob);
    assert.equal(filed.status, 201);
    assert.equal((await app.api('POST', `${path()}/reports`, report, bob)).status, 409);
    const comment = await app.api('POST', `${path()}/comments`, { body: 'Buy now' }, alice);
    const onComment = `/api/v1/comments/${comment.data.id}/reports`;
    assert.equal((await app.api('POST', onComment, report, bob)).status, 201);

    const reports = '/api/v1/admin/reports';
    assert.equal((await app.api('GET', reports, undefined, bob)).status, 403);
    assert.equal((await app.api('GET', reports, undefined, admin)).data.total, 2);
    const decision = `${reports}/${filed.data.id}`;
    assert.equal((await app.api('PATCH', decision, { status: 'resolved' }, bob)).status, 403);
    assert.equal((await app.api('PATCH', decision, { status: 'resolved' }, admin)).status, 204);
  });

  it('returns safe errors for bad requests', async () => {
    assert.equal((await app.api('GET', '/api/v1/problems/999')).status, 404);
    assert.equal((await app.api('GET', '/api/v1/problems/1%20OR%201=1')).status, 404);
    assert.equal((await app.api('GET', '/api/v1/nope')).status, 404);
    const method = await app.api('PUT', '/api/v1/problems');
    assert.equal(method.status, 405);
    assert.equal(method.headers.get('allow'), 'GET, POST');
  });

  it('rejects bad JSON, wrong content types and huge bodies', async () => {
    const post = (body: string, type: string) =>
      fetch(`${app.base}/api/v1/problems`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${alice}`, 'Content-Type': type },
        body,
      }).then((response) => response.status);
    assert.equal(await post('{', 'application/json'), 400);
    assert.equal(await post('a=1', 'text/plain'), 415);
    assert.equal(await post('x'.repeat(70_000), 'application/json'), 413);
  });

  it('sets security headers and allows only configured CORS origins', async () => {
    const allowed = await fetch(`${app.base}/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(allowed.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    const denied = await fetch(`${app.base}/health`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  });

  it('cascades deletion to related records', async () => {
    assert.equal((await app.api('DELETE', path(), undefined, alice)).status, 204);
    assert.equal((await app.api('GET', path())).status, 404);
    for (const table of ['problem_tags', 'comments', 'reports', 'votes', 'bookmarks']) {
      const row = app.db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).get();
      assert.equal(row?.['total'], 0, table);
    }
  });

  it('documents every route', () => {
    const docs = readFileSync(new URL('../docs/API.md', import.meta.url), 'utf8');
    for (const route of app.routes) {
      assert.ok(
        docs.includes(`\`${route.method} ${route.path}\``),
        `${route.method} ${route.path}`,
      );
    }
  });
});

describe('discovery', () => {
  let app: App;
  before(async () => {
    app = await startApp();
    const author = await app.register('author');
    const voter = await app.register('voter');
    const add = (title: string, extra: object) =>
      app.api('POST', '/api/v1/problems', { ...sampleProblem, title, ...extra }, author);
    await add('First problem about water', { category: 'environment', tags: ['water'] });
    await add('Second problem with 100% load', { tags: ['buses'] });
    await add('Third problem about crops', {});
    await app.api('PUT', '/api/v1/problems/1/vote', { value: 1 }, voter);
    await app.api('POST', '/api/v1/problems/2/comments', { body: 'Interesting' }, voter);
  });
  after(() => app.close());

  const ids = async (query: string) => {
    const { status, data } = await app.api('GET', `/api/v1/problems?${query}`);
    assert.equal(status, 200, JSON.stringify(data));
    return data.items.map((item: { id: number }) => item.id);
  };

  it('sorts by newest, popularity and discussion', async () => {
    assert.deepEqual(await ids(''), [3, 2, 1]);
    assert.deepEqual(await ids('sort=popular'), [1, 3, 2]);
    assert.deepEqual(await ids('sort=discussed'), [2, 3, 1]);
  });

  it('searches titles, descriptions and tags', async () => {
    assert.deepEqual(await ids('search=WATER'), [1]);
    assert.deepEqual(await ids('search=buses'), [2]);
    assert.deepEqual(await ids('search=pest%20damage'), [3, 2, 1]);
    assert.deepEqual(await ids('search=zzz'), []);
  });

  it('treats wildcards and SQL as plain text', async () => {
    assert.deepEqual(await ids('search=%25'), [2]);
    assert.deepEqual(await ids('search=_'), []);
    assert.deepEqual(await ids(`search=${encodeURIComponent("' OR 1=1 --")}`), []);
  });

  it('filters by category, tag and status', async () => {
    assert.deepEqual(await ids('category=environment'), [1]);
    assert.deepEqual(await ids('tag=Water'), [1]);
    assert.deepEqual(await ids('status=solved'), []);
  });

  it('paginates and rejects invalid query values', async () => {
    assert.deepEqual(await ids('pageSize=2&page=2'), [1]);
    assert.deepEqual(await ids('page=9'), []);
    for (const query of ['pageSize=101', 'page=0', 'sort=random', 'unknown=1']) {
      assert.equal((await app.api('GET', `/api/v1/problems?${query}`)).status, 400, query);
    }
  });
});
