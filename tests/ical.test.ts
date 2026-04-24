import { describe, expect, it } from 'vitest';

import { buildCalendarIcs, validateEventIcs } from '../src/ical';
import type { StoredEvent } from '../src/types';
import { sampleEventIcs } from './fixtures';

describe('ICS helpers', () => {
  it('validates and normalizes a VEVENT payload', () => {
    const validated = validateEventIcs(sampleEventIcs);

    expect(validated.uid).toBe('test-event-1');
    expect(validated.normalizedIcs).toContain('BEGIN:VEVENT');
    expect(validated.normalizedIcs).toContain('RRULE:FREQ=WEEKLY;COUNT=2');
  });

  it('builds a combined VCALENDAR from stored events', () => {
    const events: StoredEvent[] = [
      {
        resourceName: 'planning.ics',
        uid: 'test-event-1',
        ics: validateEventIcs(sampleEventIcs).normalizedIcs,
        etag: '"etag"',
        lastModified: new Date('2026-04-24T12:00:00Z').toUTCString()
      }
    ];

    const calendar = buildCalendarIcs(events, 'Team Calendar');

    expect(calendar).toContain('BEGIN:VCALENDAR');
    expect(calendar).toContain('X-WR-CALNAME:Team Calendar');
    expect(calendar).toContain('UID:test-event-1');
  });
});