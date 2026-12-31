import { invalid } from './errors.ts';

export const CATEGORIES = [
  'education',
  'health',
  'environment',
  'agriculture',
  'transport',
  'finance',
  'accessibility',
  'community',
  'developer-tools',
  'other',
] as const;
export const STATUSES = ['open', 'in_progress', 'solved'] as const;
export const SORTS = ['newest', 'popular', 'discussed'] as const;
export const REPORT_DECISIONS = ['resolved', 'dismissed'] as const;

export type Category = (typeof CATEGORIES)[number];
export type Status = (typeof STATUSES)[number];
export type Sort = (typeof SORTS)[number];

/** A rule returns the cleaned value, or throws a message describing what is wrong. */
export type Rule<T> = (value: unknown) => T;
type Shape = Record<string, Rule<unknown>>;
type Output<S extends Shape> = { [K in keyof S]: ReturnType<S[K]> };

class RuleError extends Error {}

const fail = (message: string): never => {
  throw new RuleError(message);
};

// Remove control characters (except tab and newline) so stored text is safe to log and display.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

export function text(min: number, max: number): Rule<string> {
  return (value) => {
    if (typeof value !== 'string') return fail('must be a string');
    const cleaned = value.replace(CONTROL_CHARS, '').trim();
    if (cleaned.length < min) return fail(`must be at least ${min} characters`);
    if (min > 0 && !/[^\s\p{Cf}]/u.test(cleaned)) return fail('must contain visible characters');
    if (cleaned.length > max) return fail(`must be at most ${max} characters`);
    return cleaned;
  };
}

/** Like `text`, for single-line fields: runs of whitespace become one space. */
export function line(min: number, max: number): Rule<string> {
  return (value) => text(min, max)(typeof value === 'string' ? value.replace(/\s+/g, ' ') : value);
}

export function oneOf<T extends string>(options: readonly T[]): Rule<T> {
  return (value) =>
    options.includes(value as T) ? (value as T) : fail(`must be one of: ${options.join(', ')}`);
}

export const email: Rule<string> = (value) => {
  const cleaned = text(3, 254)(value).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned) ? cleaned : fail('must be a valid email');
};

export const username: Rule<string> = (value) => {
  const cleaned = text(3, 30)(value).toLowerCase();
  return /^[a-z0-9_]+$/.test(cleaned)
    ? cleaned
    : fail('may only contain letters, numbers and underscores');
};

/** Passwords are never trimmed or altered. */
export const password: Rule<string> = (value) => {
  if (typeof value !== 'string') return fail('must be a string');
  return value.length >= 10 && value.length <= 128 ? value : fail('must be 10 to 128 characters');
};

export const tags: Rule<string[]> = (value) => {
  if (!Array.isArray(value)) return fail('must be an array');
  if (value.length > 8) return fail('may contain at most 8 tags');
  const cleaned = value.map((tag) => text(2, 30)(tag).toLowerCase());
  if (cleaned.some((tag) => !/^[a-z0-9][a-z0-9-]*$/.test(tag))) {
    return fail('tags may only contain letters, numbers and hyphens');
  }
  return [...new Set(cleaned)];
};

/** An http(s) link. Other schemes such as javascript: are rejected. */
export const webUrl: Rule<string> = (value) => {
  const cleaned = text(1, 300)(value);
  const url = URL.parse(cleaned);
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return fail('must be an http or https URL');
  }
  // https://github.com@evil.example really goes to evil.example.
  return url.username || url.password ? fail('must not contain a username') : url.href;
};

/** A web link, or an empty string to clear it. */
export const optionalUrl: Rule<string> = (value) => (value === '' ? '' : webUrl(value));

/** Like tags, but allows names such as C++, C# and .NET. Commas are never allowed. */
export const skills: Rule<string[]> = (value) => {
  if (!Array.isArray(value)) return fail('must be an array');
  if (value.length > 8) return fail('may contain at most 8 skills');
  const cleaned = value.map((skill) => text(1, 30)(skill).toLowerCase());
  if (cleaned.some((skill) => !/^\.?[a-z0-9][a-z0-9+#. -]*$/.test(skill))) {
    return fail('skills may only contain letters, numbers, spaces and + # . -');
  }
  return [...new Set(cleaned)];
};

export const voteValue: Rule<1 | -1> = (value) =>
  value === 1 || value === -1 ? value : fail('must be 1 or -1');

export function optional<T>(rule: Rule<T>): Rule<T | undefined> {
  return (value) => (value === undefined ? undefined : rule(value));
}

/** Validates an object against a shape, rejecting unknown fields and reporting every error. */
export function validate<S extends Shape>(input: unknown, shape: S): Output<S> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw invalid({ body: 'must be a JSON object' });
  }
  const source = input as Record<string, unknown>;
  const errors: [string, string][] = Object.keys(source)
    .filter((key) => !Object.hasOwn(shape, key))
    .map((key) => [key, 'unknown field']);
  const output: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(shape)) {
    try {
      output[key] = rule(Object.hasOwn(source, key) ? source[key] : undefined);
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
      errors.push([key, error.message]);
    }
  }
  if (errors.length > 0) throw invalid(Object.fromEntries(errors));
  return output as Output<S>;
}

export function positiveInt(fallback: number, max: number): Rule<number> {
  return (value) => {
    if (value === undefined) return fallback;
    const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
    return parsed >= 1 && parsed <= max ? parsed : fail(`must be an integer from 1 to ${max}`);
  };
}
