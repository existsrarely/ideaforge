import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';

const config = loadConfig({
  ...process.env,
  DATABASE_PATH: process.env.DATABASE_PATH || '/tmp/ideaforge.db',
  TRUST_PROXY: process.env.TRUST_PROXY || 'true',
});

export default buildApp(config).handler;
