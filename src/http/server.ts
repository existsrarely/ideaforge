import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Config } from '../config.ts';
import { AppError, invalid, notFound, unauthorized } from '../lib/errors.ts';
import { RateLimiter } from '../lib/rateLimiter.ts';
import type { Actor } from '../services/users.ts';
import type { Reply, Route, Services } from './routes.ts';

const INDEX_HTML = readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
const MAX_BODY_BYTES = 64 * 1024;
const RATE_WINDOW_MS = 60_000;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store',
};

function matchPath(pattern: string, path: string): Record<string, string> | undefined {
  const expected = pattern.split('/');
  const actual = path.split('/');
  if (expected.length !== actual.length) return undefined;
  const params: Record<string, string> = {};
  for (const [index, part] of expected.entries()) {
    const value = actual[index] ?? '';
    if (part.startsWith(':') && value) params[part.slice(1)] = value;
    else if (part !== value) return undefined;
  }
  return params;
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    // Keep draining an oversized body so the client can receive the error response.
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) {
    throw new AppError(413, 'payload_too_large', 'Request body is too large');
  }
  if (size === 0) return undefined;
  const [mediaType = ''] = (request.headers['content-type'] ?? '').split(';');
  if (mediaType.trim().toLowerCase() !== 'application/json') {
    throw new AppError(415, 'unsupported_media_type', 'Content-Type must be application/json');
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) throw invalid({ body: 'must be valid JSON' });
    throw error;
  }
}

function clientIp(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    // The last entry is the one appended by our own proxy; earlier ones are client-controlled.
    const forwarded = String(request.headers['x-forwarded-for'] ?? '')
      .split(',')
      .at(-1)
      ?.trim();
    if (forwarded) return forwarded;
  }
  return request.socket.remoteAddress ?? 'unknown';
}

function send(response: ServerResponse, reply: Reply): void {
  if (reply.body === undefined) {
    response.writeHead(reply.status).end();
    return;
  }
  response.writeHead(reply.status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(reply.body));
}

export type RequestHandler = (request: IncomingMessage, response: ServerResponse) => Promise<void>;

export function createHandler(config: Config, services: Services, routes: Route[]): RequestHandler {
  const limiters = {
    auth: new RateLimiter(config.authRateLimit, RATE_WINDOW_MS),
    write: new RateLimiter(config.writeRateLimit, RATE_WINDOW_MS),
  };

  async function dispatch(request: IncomingMessage, response: ServerResponse): Promise<Reply> {
    const url = new URL(`http://localhost${request.url ?? '/'}`);
    const candidates = routes.flatMap((route) => {
      const params = matchPath(route.path, url.pathname);
      return params ? [{ route, params }] : [];
    });
    if (candidates.length === 0) throw notFound('Route');

    if (request.method === 'OPTIONS') return { status: 204 };
    const method = request.method === 'HEAD' ? 'GET' : request.method;
    const match = candidates.find(({ route }) => route.method === method);
    if (!match) {
      response.setHeader('Allow', candidates.map(({ route }) => route.method).join(', '));
      throw new AppError(405, 'method_not_allowed', 'Method not allowed');
    }
    const { route, params } = match;

    // Limit before authentication so token guessing is throttled too.
    if (route.method !== 'GET') {
      const kind = route.limit ?? 'write';
      const wait = limiters[kind].hit(clientIp(request, config.trustProxy));
      if (wait > 0) {
        response.setHeader('Retry-After', wait);
        throw new AppError(429, 'rate_limited', 'Too many requests, try again later');
      }
    }

    let actor: Actor = { id: 0, role: 'user' };
    let token = '';
    if (route.access === 'user') {
      token = /^Bearer ([\w-]+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? '';
      if (!token) throw unauthorized();
      actor = services.users.authenticate(token);
    }
    const body = method === 'GET' ? undefined : await readJson(request);
    // The body can arrive slowly: the session or account may be gone by now.
    if (route.access === 'user') actor = services.users.authenticate(token);

    return route.handle({
      params,
      query: Object.fromEntries(url.searchParams),
      actor,
      token,
      body,
    });
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    const origin = request.headers.origin;
    // The response depends on Origin whether or not this one is allowed.
    if (config.corsOrigins.length > 0) response.setHeader('Vary', 'Origin');
    if (origin && config.corsOrigins.includes(origin)) {
      response.setHeader('Access-Control-Allow-Origin', origin);
      response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      response.setHeader('Access-Control-Expose-Headers', 'Retry-After');
    }
    const pathname = new URL(`http://localhost${request.url ?? '/'}`).pathname;
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      (pathname === '/' || pathname === '/index.html')
    ) {
      response.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'",
      );
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(request.method === 'HEAD' ? undefined : INDEX_HTML);
      return;
    }
    try {
      send(response, await dispatch(request, response));
    } catch (error) {
      if (error instanceof AppError) {
        const { status, code, message, fields } = error;
        if (status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
        send(response, { status, body: { error: { code, message, fields } } });
      } else {
        console.error(error);
        send(response, {
          status: 500,
          body: { error: { code: 'internal_error', message: 'Something went wrong' } },
        });
      }
    }
  }

  return handle;
}

export function createApp(config: Config, services: Services, routes: Route[]): Server {
  const handler = createHandler(config, services, routes);
  const server = createServer((request, response) => void handler(request, response));
  server.requestTimeout = 30_000;
  return server;
}
