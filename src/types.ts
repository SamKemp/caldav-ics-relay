export interface Config {
  port: number;
  dataDir: string;
  caldavUsername: string;
  caldavPassword: string;
  icsPublicToken?: string;
  calendarName: string;
  baseUrl: string;
}

export interface ValidatedEvent {
  uid: string;
  normalizedIcs: string;
  lastModified?: string;
  created?: string;
}

export interface StoredEvent {
  resourceName: string;
  uid: string;
  ics: string;
  etag: string;
  lastModified: string;
}

export interface CalendarResourceMetadata {
  uid: string;
  etag: string;
  lastModified: string;
}

export interface CalendarMetadata {
  calendarName: string;
  createdAt: string;
  updatedAt: string;
  resources: Record<string, CalendarResourceMetadata>;
}

export interface PutEventResult extends StoredEvent {
  created: boolean;
}

export interface PublicCalendarResult {
  body: string;
  etag: string;
  lastModified: string;
}