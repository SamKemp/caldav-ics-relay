import fs from 'node:fs/promises';
import path from 'node:path';

import { buildCalendarIcs, createEtag, validateEventIcs } from './ical';
import type {
  CalendarMetadata,
  CalendarResourceMetadata,
  PublicCalendarResult,
  PutEventResult,
  StoredEvent
} from './types';

function toHttpDate(date: Date): string {
  return date.toUTCString();
}

function sanitizeResourceName(resourceName: string): string {
  const trimmed = resourceName.trim().replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('/') || trimmed.includes('..')) {
    throw new Error('Invalid resource name');
  }

  return trimmed;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export class FileStorage {
  private readonly eventsDir: string;

  private readonly metadataFile: string;

  constructor(private readonly dataDir: string, private readonly calendarName: string) {
    this.eventsDir = path.join(this.dataDir, 'events');
    this.metadataFile = path.join(this.dataDir, 'calendar.json');
  }

  async initialize(): Promise<void> {
    await fs.mkdir(this.eventsDir, { recursive: true });

    if (!(await fileExists(this.metadataFile))) {
      const now = new Date().toISOString();
      const metadata: CalendarMetadata = {
        calendarName: this.calendarName,
        createdAt: now,
        updatedAt: now,
        resources: {}
      };

      await this.writeMetadata(metadata);
    }
  }

  async getMetadata(): Promise<CalendarMetadata> {
    await this.initialize();
    const raw = await fs.readFile(this.metadataFile, 'utf8');
    const parsed = JSON.parse(raw) as CalendarMetadata;

    return {
      ...parsed,
      calendarName: parsed.calendarName || this.calendarName,
      resources: parsed.resources || {}
    };
  }

  async listEvents(): Promise<StoredEvent[]> {
    const metadata = await this.getMetadata();
    const events: StoredEvent[] = [];

    for (const [resourceName, resourceMetadata] of Object.entries(metadata.resources)) {
      const eventPath = this.getEventPath(resourceMetadata.uid);
      if (!(await fileExists(eventPath))) {
        continue;
      }

      const ics = await fs.readFile(eventPath, 'utf8');
      events.push({
        resourceName,
        uid: resourceMetadata.uid,
        ics,
        etag: resourceMetadata.etag,
        lastModified: resourceMetadata.lastModified
      });
    }

    return events.sort((left, right) => left.resourceName.localeCompare(right.resourceName));
  }

  async getEventByResource(resourceName: string): Promise<StoredEvent | null> {
    const safeResourceName = sanitizeResourceName(resourceName);
    const metadata = await this.getMetadata();
    const resourceMetadata = metadata.resources[safeResourceName];
    if (!resourceMetadata) {
      return null;
    }

    const eventPath = this.getEventPath(resourceMetadata.uid);
    if (!(await fileExists(eventPath))) {
      return null;
    }

    const ics = await fs.readFile(eventPath, 'utf8');
    return {
      resourceName: safeResourceName,
      uid: resourceMetadata.uid,
      ics,
      etag: resourceMetadata.etag,
      lastModified: resourceMetadata.lastModified
    };
  }

  async putEvent(resourceName: string, ics: string): Promise<PutEventResult> {
    const safeResourceName = sanitizeResourceName(resourceName);
    const validated = validateEventIcs(ics);
    const metadata = await this.getMetadata();
    const previousMetadata = metadata.resources[safeResourceName];
    const wasCreated = !previousMetadata;
    const now = new Date();
    const nowIso = now.toISOString();
    const httpDate = toHttpDate(now);

    for (const [existingResourceName, existingResourceMetadata] of Object.entries(metadata.resources)) {
      if (existingResourceName !== safeResourceName && existingResourceMetadata.uid === validated.uid) {
        delete metadata.resources[existingResourceName];
      }
    }

    if (previousMetadata && previousMetadata.uid !== validated.uid) {
      const stillReferenced = Object.entries(metadata.resources).some(
        ([existingResourceName, existingResourceMetadata]) =>
          existingResourceName !== safeResourceName && existingResourceMetadata.uid === previousMetadata.uid
      );

      if (!stillReferenced) {
        await fs.rm(this.getEventPath(previousMetadata.uid), { force: true });
      }
    }

    await fs.writeFile(this.getEventPath(validated.uid), validated.normalizedIcs, 'utf8');

    const resourceMetadata: CalendarResourceMetadata = {
      uid: validated.uid,
      etag: createEtag(validated.normalizedIcs),
      lastModified: httpDate
    };

    metadata.calendarName = this.calendarName;
    metadata.updatedAt = nowIso;
    metadata.resources[safeResourceName] = resourceMetadata;
    await this.writeMetadata(metadata);

    return {
      resourceName: safeResourceName,
      uid: validated.uid,
      ics: validated.normalizedIcs,
      etag: resourceMetadata.etag,
      lastModified: resourceMetadata.lastModified,
      created: wasCreated
    };
  }

  async deleteEvent(resourceName: string): Promise<boolean> {
    const safeResourceName = sanitizeResourceName(resourceName);
    const metadata = await this.getMetadata();
    const resourceMetadata = metadata.resources[safeResourceName];

    if (!resourceMetadata) {
      return false;
    }

    delete metadata.resources[safeResourceName];

    const isUidReferenced = Object.values(metadata.resources).some(
      (existingResourceMetadata) => existingResourceMetadata.uid === resourceMetadata.uid
    );

    if (!isUidReferenced) {
      await fs.rm(this.getEventPath(resourceMetadata.uid), { force: true });
    }

    metadata.updatedAt = new Date().toISOString();
    await this.writeMetadata(metadata);
    return true;
  }

  async buildPublicCalendar(): Promise<PublicCalendarResult> {
    const metadata = await this.getMetadata();
    const events = await this.listEvents();
    const body = buildCalendarIcs(events, metadata.calendarName || this.calendarName);
    const latestEventDate = events.reduce<number>((maxValue, event) => {
      const parsed = Date.parse(event.lastModified);
      return Number.isFinite(parsed) ? Math.max(maxValue, parsed) : maxValue;
    }, Date.parse(metadata.updatedAt));

    return {
      body,
      etag: createEtag(body),
      lastModified: new Date(latestEventDate || Date.now()).toUTCString()
    };
  }

  private getEventPath(uid: string): string {
    return path.join(this.eventsDir, `${encodeURIComponent(uid)}.ics`);
  }

  private async writeMetadata(metadata: CalendarMetadata): Promise<void> {
    await fs.writeFile(this.metadataFile, JSON.stringify(metadata, null, 2), 'utf8');
  }
}