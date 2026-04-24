import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { FileStorage } from '../src/storage';
import { sampleEventIcs } from './fixtures';

const tempDirectories: string[] = [];

async function createTempStorage(): Promise<FileStorage> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'caldav-ics-relay-storage-'));
  tempDirectories.push(tempDir);
  const storage = new FileStorage(tempDir, 'Test Calendar');
  await storage.initialize();
  return storage;
}

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

describe('FileStorage', () => {
  it('stores and retrieves an event by resource name', async () => {
    const storage = await createTempStorage();

    const stored = await storage.putEvent('planning.ics', sampleEventIcs);
    const loaded = await storage.getEventByResource('planning.ics');

    expect(stored.uid).toBe('test-event-1');
    expect(loaded?.ics).toContain('SUMMARY:Planning');
    expect(loaded?.etag).toBe(stored.etag);
  });

  it('deletes stored events and removes the backing file', async () => {
    const storage = await createTempStorage();
    await storage.putEvent('planning.ics', sampleEventIcs);

    const deleted = await storage.deleteEvent('planning.ics');
    const remaining = await storage.listEvents();

    expect(deleted).toBe(true);
    expect(remaining).toHaveLength(0);
  });
});