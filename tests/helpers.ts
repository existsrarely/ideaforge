import type { AddressInfo } from 'node:net';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';

export const PASSWORD = 'correct-horse-battery';

export const sampleProblem = {
  title: 'Farmers cannot predict pest outbreaks',
  description: 'Small farmers notice pest damage only after much of the crop is already lost.',
  affectedPeople: 'Smallholder farmers',
  desiredOutcome: 'An early warning that works on basic phones',
  category: 'agriculture',
  tags: ['farming', 'sms'],
};

/** Starts the real application on a random port with a private in-memory database. */
export async function startApp(env: NodeJS.ProcessEnv = {}) {
  const app = buildApp(
    loadConfig({
      DATABASE_PATH: ':memory:',
      AUTH_RATE_LIMIT: '1000',
      WRITE_RATE_LIMIT: '1000',
      ...env,
    }),
  );
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

  async function api(method: string, path: string, body?: unknown, token?: string) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
    });
    const text = await response.text();
    // Test assertions inspect arbitrary response shapes.
    const data = (text ? JSON.parse(text) : undefined) as any;
    return { status: response.status, data, headers: response.headers };
  }

  async function register(name: string): Promise<string> {
    const { status, data } = await api('POST', '/api/v1/auth/register', {
      email: `${name}@example.com`,
      username: name,
      password: PASSWORD,
      displayName: name,
    });
    if (status !== 201) throw new Error(`Registration failed: ${JSON.stringify(data)}`);
    return data.token as string;
  }

  async function close(): Promise<void> {
    app.server.closeAllConnections();
    await new Promise((resolve) => app.server.close(resolve));
    app.db.close();
  }

  return { ...app, base, api, register, close };
}
