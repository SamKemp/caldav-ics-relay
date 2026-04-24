import crypto from 'node:crypto';

import ICAL from 'ical.js';

import type { StoredEvent, ValidatedEvent } from './types';

const PROD_ID = '-//caldav-ics-relay//EN';

function cloneComponent(component: ICAL.Component): ICAL.Component {
  return new ICAL.Component(component.toJSON());
}

function cloneProperty(property: ICAL.Property): ICAL.Property {
  return new ICAL.Property(property.toJSON());
}

function hashContent(value: string): string {
  return `"${crypto.createHash('sha1').update(value).digest('hex')}"`;
}

function getFirstSubcomponent(component: ICAL.Component, name: string): ICAL.Component | null {
  const subcomponents = component.getAllSubcomponents(name);
  return subcomponents.length > 0 ? subcomponents[0] : null;
}

function getPropertyValue(component: ICAL.Component, name: string): string | undefined {
  const property = component.getFirstProperty(name);
  if (!property) {
    return undefined;
  }

  const value = property.getFirstValue();
  if (value == null) {
    return undefined;
  }

  return typeof value === 'string' ? value : String(value);
}

function ensureRequiredCalendarProperties(component: ICAL.Component): void {
  if (!component.getFirstPropertyValue('version')) {
    component.addPropertyWithValue('version', '2.0');
  }

  if (!component.getFirstPropertyValue('prodid')) {
    component.addPropertyWithValue('prodid', PROD_ID);
  }

  if (!component.getFirstPropertyValue('calscale')) {
    component.addPropertyWithValue('calscale', 'GREGORIAN');
  }
}

export function parseCalendar(input: string): ICAL.Component {
  const parsed = ICAL.parse(input);
  return new ICAL.Component(parsed);
}

export function validateEventIcs(input: string): ValidatedEvent {
  const calendar = parseCalendar(input);
  if (calendar.name !== 'vcalendar') {
    throw new Error('Payload must contain a VCALENDAR');
  }

  ensureRequiredCalendarProperties(calendar);

  const events = calendar.getAllSubcomponents('vevent');
  if (events.length !== 1) {
    throw new Error('Payload must contain exactly one VEVENT');
  }

  const event = events[0];
  const uid = getPropertyValue(event, 'uid');
  if (!uid) {
    throw new Error('VEVENT is missing UID');
  }

  if (!event.getFirstProperty('dtstart')) {
    throw new Error('VEVENT is missing DTSTART');
  }

  if (!event.getFirstProperty('summary')) {
    throw new Error('VEVENT is missing SUMMARY');
  }

  const normalizedCalendar = new ICAL.Component(['vcalendar', [], []]);
  ensureRequiredCalendarProperties(normalizedCalendar);

  for (const propertyName of ['method', 'x-wr-calname']) {
    const property = calendar.getFirstProperty(propertyName);
    if (property) {
      normalizedCalendar.addProperty(cloneProperty(property));
    }
  }

  for (const timezone of calendar.getAllSubcomponents('vtimezone')) {
    normalizedCalendar.addSubcomponent(cloneComponent(timezone));
  }

  normalizedCalendar.addSubcomponent(cloneComponent(event));

  return {
    uid,
    normalizedIcs: `${normalizedCalendar.toString()}\r\n`,
    created: getPropertyValue(event, 'created'),
    lastModified: getPropertyValue(event, 'last-modified')
  };
}

export function buildCalendarIcs(events: StoredEvent[], calendarName: string): string {
  const calendar = new ICAL.Component(['vcalendar', [], []]);
  calendar.addPropertyWithValue('version', '2.0');
  calendar.addPropertyWithValue('prodid', PROD_ID);
  calendar.addPropertyWithValue('calscale', 'GREGORIAN');
  calendar.addPropertyWithValue('x-wr-calname', calendarName);

  const timezoneIds = new Set<string>();

  for (const storedEvent of events) {
    const parsed = parseCalendar(storedEvent.ics);
    for (const timezone of parsed.getAllSubcomponents('vtimezone')) {
      const tzid = timezone.getFirstPropertyValue('tzid');
      const key = typeof tzid === 'string' ? tzid : JSON.stringify(timezone.toJSON());
      if (!timezoneIds.has(key)) {
        timezoneIds.add(key);
        calendar.addSubcomponent(cloneComponent(timezone));
      }
    }

    const event = getFirstSubcomponent(parsed, 'vevent');
    if (event) {
      calendar.addSubcomponent(cloneComponent(event));
    }
  }

  return `${calendar.toString()}\r\n`;
}

export function createEtag(content: string): string {
  return hashContent(content);
}