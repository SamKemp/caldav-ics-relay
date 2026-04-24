import express from 'express';

import { requirePublicToken } from './auth';
import { createCaldavRouter, CALDAV_ROOT } from './caldav';
import { loadConfig } from './config';
import { FileStorage } from './storage';
import type { Config } from './types';

export function createApp(config: Config, storage = new FileStorage(config.dataDir, config.calendarName)) {
  const app = express();

  app.disable('x-powered-by');
  app.use((request, _response, next) => {
    const methodOverride = request.header('x-http-method-override');
    if (methodOverride) {
      request.method = methodOverride.toUpperCase();
    }

    next();
  });
  app.use(express.text({ limit: '2mb', type: '*/*' }));

  app.get('/health', async (_request, response) => {
    const events = await storage.listEvents();
    response.json({ status: 'ok', eventCount: events.length });
  });

  app.get('/calendar.ics', requirePublicToken(config), async (_request, response) => {
    const calendar = await storage.buildPublicCalendar();
    response.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    response.setHeader('ETag', calendar.etag);
    response.setHeader('Last-Modified', calendar.lastModified);
    response.send(calendar.body);
  });

  app.get('/.well-known/caldav', (_request, response) => {
    response.redirect(301, CALDAV_ROOT);
  });

  app.use(CALDAV_ROOT, createCaldavRouter(config, storage));

  app.use((_request, response) => {
    response.status(404).json({ error: 'Not found' });
  });

  return { app, storage };
}

async function start(): Promise<void> {
  const config = loadConfig();
  const { app, storage } = createApp(config);
  await storage.initialize();

  app.listen(config.port, () => {
    process.stdout.write(`caldav-ics-relay listening on ${config.baseUrl}\n`);
  });
}

if (require.main === module) {
  start().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
    process.exit(1);
  });
}