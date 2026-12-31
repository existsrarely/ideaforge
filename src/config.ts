/** Runtime configuration, read once from environment variables. */
export interface Config {
  port: number;
  host: string;
  databasePath: string;
  sessionTtlHours: number;
  corsOrigins: string[];
  /** Trust X-Forwarded-For. Enable only behind a reverse proxy you control. */
  trustProxy: boolean;
  authRateLimit: number;
  writeRateLimit: number;
}

function integer(env: NodeJS.ProcessEnv, name: string, fallback: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}`);
  }
  return value;
}

function boolean(env: NodeJS.ProcessEnv, name: string): boolean {
  const raw = env[name];
  if (raw && raw !== 'true' && raw !== 'false') throw new Error(`${name} must be true or false`);
  return raw === 'true';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: integer(env, 'PORT', 3000, 65535),
    host: env['HOST'] || '127.0.0.1',
    databasePath: env['DATABASE_PATH'] || './data/ideaforge.db',
    sessionTtlHours: integer(env, 'SESSION_TTL_HOURS', 168, 8760),
    corsOrigins: (env['CORS_ORIGINS'] ?? '')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    trustProxy: boolean(env, 'TRUST_PROXY'),
    authRateLimit: integer(env, 'AUTH_RATE_LIMIT', 10, 100000),
    writeRateLimit: integer(env, 'WRITE_RATE_LIMIT', 60, 100000),
  };
}
