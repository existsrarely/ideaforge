import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';
import { sampleProblem, startApp } from './helpers.ts';

describe('regressions', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let token: string;
  before(async () => {
    app = await startApp();
    token = await app.register('author');
  });
  after(() => app.close());

  it('rejects an empty problem update instead of changing updatedAt', async () => {
    const { data } = await app.api('POST', '/api/v1/problems', sampleProblem, token);
    const empty = await app.api('PATCH', `/api/v1/problems/${data.id}`, {}, token);
    assert.equal(empty.status, 400);
  });

  it('keeps titles and display names on one line', async () => {
    const title = 'Buses are\n\nalways\tlate here';
    const created = await app.api('POST', '/api/v1/problems', { ...sampleProblem, title }, token);
    assert.equal(created.data.title, 'Buses are always late here');
    const me = await app.api('PATCH', '/api/v1/me', { displayName: 'A\nB' }, token);
    assert.equal(me.data.displayName, 'A B');
  });

  it('rejects content types that only start like JSON', async () => {
    const response = await fetch(`${app.base}/api/v1/problems`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/jsonp' },
      body: '{}',
    });
    assert.equal(response.status, 415);
  });

  it('make-admin reads the same .env file as the server', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ideaforge-'));
    try {
      for (const name of ['src', 'scripts', 'package.json']) {
        cpSync(new URL(`../${name}`, import.meta.url), join(dir, name), { recursive: true });
      }
      writeFileSync(join(dir, '.env'), 'DATABASE_PATH=./custom.db\n');
      const db = openDatabase(join(dir, 'custom.db'));
      db.exec(`INSERT INTO users (email, username, display_name, password_hash, created_at)
        VALUES ('a@example.com', 'a', 'A', 'x', 'now')`);
      db.close();
      const env = { PATH: process.env['PATH'] };
      execFileSync('npm', ['run', 'make-admin', '--', 'a@example.com'], { cwd: dir, env });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('answers HEAD like GET, without a body', async () => {
    const response = await fetch(`${app.base}/health`, { method: 'HEAD' });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '');
  });

  it('accepts the Bearer scheme in any letter case and challenges on 401', async () => {
    const headers = { Authorization: `bearer ${token}` };
    assert.equal((await fetch(`${app.base}/api/v1/me`, { headers })).status, 200);
    const anonymous = await app.api('GET', '/api/v1/me');
    assert.equal(anonymous.headers.get('www-authenticate'), 'Bearer');
  });

  it('rejects text made only of invisible characters', async () => {
    const title = '\u200B'.repeat(12);
    const made = await app.api('POST', '/api/v1/problems', { ...sampleProblem, title }, token);
    assert.equal(made.status, 400);
  });

  it('shows admins what was reported', async () => {
    const admin = await app.register('moderator');
    app.services.users.promoteToAdmin('moderator@example.com');
    const { data } = await app.api('POST', '/api/v1/problems', sampleProblem, token);
    const base = `/api/v1/problems/${data.id}`;
    const comment = await app.api('POST', `${base}/comments`, { body: 'Bad comment' }, token);
    const reason = { reason: 'Please review this' };
    await app.api('POST', `/api/v1/comments/${comment.data.id}/reports`, reason, admin);
    await app.api('POST', `${base}/reports`, reason, admin);
    const reports = await app.api('GET', '/api/v1/admin/reports', undefined, admin);
    const content = reports.data.items.map((item: { content: string }) => item.content);
    assert.deepEqual(content, ['Bad comment', sampleProblem.title]);
  });

  it('catches configuration mistakes', () => {
    assert.throws(() => loadConfig({ TRUST_PROXY: 'yes' }), /TRUST_PROXY/);
    const config = loadConfig({ CORS_ORIGINS: 'http://localhost:5173/' });
    assert.deepEqual(config.corsOrigins, ['http://localhost:5173']);
  });
});
