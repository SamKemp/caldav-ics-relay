import path from 'node:path';

import type { Config } from './types';

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
}

export function loadConfig(): Config {
  const port = Number.parseInt(process.env.PORT ?? '3000', 10);
  if (!Number.isFinite(port) || port <= 0) {
    throw new Error('PORT must be a positive integer');
  }

  const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(process.cwd(), 'data'));

  return {
    port,
    dataDir,
    caldavUsername: requireEnv('CALDAV_USERNAME', 'calendar'),
    caldavPassword: requireEnv('CALDAV_PASSWORD', 'calendar'),
    icsPublicToken: process.env.ICS_PUBLIC_TOKEN || undefined,
    calendarName: process.env.CALENDAR_NAME || 'Relay Calendar',
    baseUrl: normalizeBaseUrl(process.env.BASE_URL || `http://localhost:${port}`)
  };
}