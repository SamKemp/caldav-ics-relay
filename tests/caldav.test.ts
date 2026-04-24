import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/server';
import type { Config } from '../src/types';
import { sampleEventIcs } from './fixtures';

let tempDir = '';

async function buildTestApp() {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'caldav-ics-relay-app-'));
  const config: Config = {
    port: 3000,
    dataDir: tempDir,
    caldavUsername: 'user',
    caldavPassword: 'pass',
    icsPublicToken: 'public-token',
    calendarName: 'Test Calendar',
    baseUrl: 'http://localhost:3000'
  };

  const { app, storage } = createApp(config);
  await storage.initialize();
  return { app, config };
}

beforeEach(async () => {
  tempDir = '';
});

afterEach(async () => {
  if (tempDir) {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

describe('CalDAV endpoints', () => {
  it('requires basic auth for CalDAV routes', async () => {
    const { app } = await buildTestApp();

    const response = await request(app).options('/caldav/calendar/');

    expect(response.status).toBe(401);
  });

  it('stores an event via PUT and exposes it in REPORT output', async () => {
    const { app } = await buildTestApp();

    await request(app)
      .put('/caldav/calendar/planning.ics')
      .auth('user', 'pass')
      .set('Content-Type', 'text/calendar')
      .send(sampleEventIcs)
      .expect(201);

    const propfind = await request(app)
      .post('/caldav/calendar/')
      .auth('user', 'pass')
      .set('X-HTTP-Method-Override', 'PROPFIND')
      .set('Depth', '1');

    expect(propfind.status).toBe(207);
    expect(propfind.text).toContain('planning.ics');
  });

  it('supports REPORT and public ICS retrieval', async () => {
    const { app } = await buildTestApp();

    await request(app)
      .put('/caldav/calendar/planning.ics')
      .auth('user', 'pass')
      .set('Content-Type', 'text/calendar')
      .send(sampleEventIcs)
      .expect(201);

    const report = await request(app)
      .post('/caldav/calendar/')
      .auth('user', 'pass')
      .set('X-HTTP-Method-Override', 'REPORT')
      .set('Depth', '1')
      .set('Content-Type', 'application/xml; charset=utf-8')
      .send(`<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
</c:calendar-query>`);

    expect(report.status).toBe(207);
    expect(report.text).toContain('planning.ics');
    expect(report.text).toContain('SUMMARY:Planning');

    const publicCalendar = await request(app).get('/calendar.ics?token=public-token');
    expect(publicCalendar.status).toBe(200);
    expect(publicCalendar.text).toContain('BEGIN:VCALENDAR');
    expect(publicCalendar.text).toContain('UID:test-event-1');
  });
});