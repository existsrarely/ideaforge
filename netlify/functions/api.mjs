import { Readable } from 'node:stream';
import { buildApp } from '../../src/app.ts';
import { loadConfig } from '../../src/config.ts';

const config = loadConfig({
  ...process.env,
  DATABASE_PATH: process.env.DATABASE_PATH || '/tmp/ideaforge.db',
  TRUST_PROXY: process.env.TRUST_PROXY || 'true',
});
const handler = buildApp(config).handler;

export async function handlerEvent(event) {
  const query = new URLSearchParams(event.queryStringParameters || {}).toString();
  const request = Readable.from(
    event.body ? [Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8')] : [],
  );
  request.method = event.httpMethod;
  request.url = event.path + (query ? `?${query}` : '');
  request.headers = Object.fromEntries(
    Object.entries(event.headers || {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  request.socket = {
    remoteAddress: request.headers['x-forwarded-for']?.split(',').at(-1)?.trim() || '127.0.0.1',
  };

  const headers = {};
  let statusCode = 200;
  let body = '';
  const response = {
    setHeader(name, value) {
      headers[name.toLowerCase()] = String(value);
    },
    writeHead(status, values = {}) {
      statusCode = status;
      for (const [name, value] of Object.entries(values)) this.setHeader(name, value);
      return this;
    },
    end(value) {
      if (value) body += Buffer.isBuffer(value) ? value.toString('utf8') : String(value);
    },
  };

  await handler(request, response);
  return { statusCode, headers, body };
}

export { handlerEvent as handler };
