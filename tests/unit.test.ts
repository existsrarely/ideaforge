import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { AppError } from '../src/lib/errors.ts';
import { RateLimiter } from '../src/lib/rateLimiter.ts';
import { hashPassword, verifyPassword } from '../src/lib/security.ts';
import * as v from '../src/lib/validation.ts';

const fieldsOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof AppError);
    return error.fields;
  }
  return assert.fail('expected a validation error');
};

describe('validation', () => {
  it('trims text and strips control characters', () => {
    assert.equal(v.text(1, 10)('  a\u0000b\u007F  '), 'ab');
  });

  it('enforces length limits after trimming', () => {
    assert.throws(() => v.text(3, 5)('  ab  '));
    assert.throws(() => v.text(3, 5)('abcdef'));
  });

  it('normalises emails, usernames and tags', () => {
    assert.equal(v.email(' A@Example.COM '), 'a@example.com');
    assert.equal(v.username('Dev_1'), 'dev_1');
    assert.deepEqual(v.tags(['AI', 'ai', 'web-app']), ['ai', 'web-app']);
  });

  it('rejects malformed values', () => {
    assert.throws(() => v.email('not-an-email'));
    assert.throws(() => v.username('has space'));
    assert.throws(() => v.password('short'));
    assert.throws(() => v.password('x'.repeat(129)));
    assert.throws(() => v.tags(Array(9).fill('tag')));
    assert.throws(() => v.tags(['bad tag']));
    assert.throws(() => v.voteValue(2));
    assert.throws(() => v.positiveInt(1, 10)('1.5'));
    assert.throws(() => v.positiveInt(1, 10)('11'));
  });

  it('does not alter passwords', () => {
    assert.equal(v.password('  spaced password  '), '  spaced password  ');
  });

  it('reports every invalid and unknown field at once', () => {
    const fields = fieldsOf(() =>
      v.validate({ role: 'admin', email: 'x' }, { email: v.email, username: v.username }),
    );
    assert.deepEqual(Object.keys(fields ?? {}).sort(), ['email', 'role', 'username']);
  });

  it('rejects non-object input', () => {
    for (const input of [null, [], 'text', undefined]) {
      assert.ok(fieldsOf(() => v.validate(input, {}))?.['body']);
    }
  });
});

describe('passwords', () => {
  it('stores salted hashes that verify only the right password', async () => {
    const first = await hashPassword('correct-horse-battery');
    const second = await hashPassword('correct-horse-battery');
    assert.notEqual(first, second);
    assert.ok(!first.includes('correct'));
    assert.equal(await verifyPassword('correct-horse-battery', first), true);
    assert.equal(await verifyPassword('wrong-password-here', first), false);
    assert.equal(await verifyPassword('anything', 'malformed'), false);
  });
});

describe('rate limiter', () => {
  it('blocks after the limit and recovers after the window', () => {
    let time = 0;
    const limiter = new RateLimiter(2, 1000, () => time);
    assert.equal(limiter.hit('a'), 0);
    assert.equal(limiter.hit('a'), 0);
    assert.equal(limiter.hit('a'), 1);
    assert.equal(limiter.hit('b'), 0);
    time = 1001;
    assert.equal(limiter.hit('a'), 0);
  });
});

describe('config', () => {
  it('has safe defaults', () => {
    const config = loadConfig({});
    assert.equal(config.host, '127.0.0.1');
    assert.equal(config.trustProxy, false);
    assert.deepEqual(config.corsOrigins, []);
  });

  it('rejects invalid numbers', () => {
    assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT/);
    assert.throws(() => loadConfig({ SESSION_TTL_HOURS: '0' }), /SESSION_TTL_HOURS/);
  });
});
