# caldav-ics-relay

`caldav-ics-relay` is a small self-hosted Node.js and TypeScript service that accepts CalDAV event uploads from authenticated clients and republishes the resulting calendar as a public read-only `.ics` feed.

It is intentionally narrow in scope:

- Single user
- Single calendar
- Filesystem-backed event storage
- Public aggregated ICS feed
- Enough CalDAV support for basic event sync by common clients

## Features

- Node.js + TypeScript implementation
- Express-based HTTP server
- Basic authentication for CalDAV clients
- Local disk storage under `/data/events` and `/data/calendar.json`
- Public `/calendar.ics` endpoint with optional token protection
- `/health` endpoint for health checks
- Standards-based VCALENDAR and VEVENT parsing via `ical.js`
- Preserves UID, DTSTART, DTEND, SUMMARY, DESCRIPTION, LOCATION, RRULE, EXDATE, STATUS, CREATED, LAST-MODIFIED and other valid event properties present in the stored VEVENT
- ETag and Last-Modified support on event resources and public ICS output
- Docker-friendly packaging

## Supported CalDAV behavior

This server implements a minimal subset of CalDAV for a single calendar:

- `OPTIONS` for capability discovery
- `GET` on individual event resources
- `PUT` to create or update event resources
- `DELETE` to remove event resources
- `PROPFIND` for calendar discovery and resource property lookup
- `REPORT` with `calendar-query` semantics returning stored VEVENTs

Calendar discovery paths:

- `/.well-known/caldav`
- `/caldav`
- `/caldav/principals/user/`
- `/caldav/calendar/`

## Unsupported or partial behavior

Compared with a full CalDAV server, this project does not implement:

- Multi-user support
- Multiple calendars per user
- Scheduling, invitations, free/busy, inbox/outbox
- Access control lists beyond one Basic Auth credential pair
- Sync tokens and incremental sync collections
- Full CalDAV XML property negotiation
- Complex recurrence expansion on the server side
- Per-client state tracking, locking, or conflict resolution semantics beyond simple overwrite

Clients that rely on advanced CalDAV groupware behavior may not work correctly.

## Configuration

Environment variables:

- `PORT` HTTP port to listen on. Default: `3000`
- `DATA_DIR` directory used for persisted storage. Default: `./data`
- `CALDAV_USERNAME` Basic Auth username for CalDAV routes
- `CALDAV_PASSWORD` Basic Auth password for CalDAV routes
- `ICS_PUBLIC_TOKEN` Optional token required for `/calendar.ics?token=...`
- `CALENDAR_NAME` Display name for the single calendar. Default: `Relay Calendar`
- `BASE_URL` Public base URL used in CalDAV discovery responses. Default: `http://localhost:$PORT`

## Local development

```bash
npm install
npm run dev
```

Build and run:

```bash
npm run build
PORT=3000 \
DATA_DIR=./data \
CALDAV_USERNAME=calendar \
CALDAV_PASSWORD=secret \
ICS_PUBLIC_TOKEN=public-token \
CALENDAR_NAME="Relay Calendar" \
BASE_URL=http://localhost:3000 \
npm start
```

## Docker

Build and run with Docker:

```bash
docker build -t caldav-ics-relay .
docker run --rm \
  -p 3000:3000 \
  -e PORT=3000 \
  -e DATA_DIR=/data \
  -e CALDAV_USERNAME=calendar \
  -e CALDAV_PASSWORD=secret \
  -e ICS_PUBLIC_TOKEN=public-token \
  -e CALENDAR_NAME="Relay Calendar" \
  -e BASE_URL=http://localhost:3000 \
  -v "$PWD/data:/data" \
  caldav-ics-relay
```

Or with Compose:

```bash
docker compose up --build
```

## Storage layout

```text
/data/events/<uid>.ics
/data/calendar.json
```

`calendar.json` stores the single calendar metadata and the mapping between resource URLs and event UIDs.

## Example curl commands

Create or update an event:

```bash
curl -i \
  -u calendar:secret \
  -X PUT http://localhost:3000/caldav/calendar/test-event-1.ics \
  -H 'Content-Type: text/calendar' \
  --data-binary @event.ics
```

Fetch a stored event resource:

```bash
curl -i \
  -u calendar:secret \
  http://localhost:3000/caldav/calendar/test-event-1.ics
```

List events through CalDAV `REPORT`:

```bash
curl -i \
  -u calendar:secret \
  -X REPORT http://localhost:3000/caldav/calendar/ \
  -H 'Depth: 1' \
  -H 'Content-Type: application/xml; charset=utf-8' \
  --data-binary @- <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
</c:calendar-query>
XML
```

Fetch the public ICS feed:

```bash
curl -i "http://localhost:3000/calendar.ics?token=public-token"
```

Delete an event:

```bash
curl -i \
  -u calendar:secret \
  -X DELETE http://localhost:3000/caldav/calendar/test-event-1.ics
```

Healthcheck:

```bash
curl -i http://localhost:3000/health
```

## Notes on validation

- Uploads must be valid iCalendar payloads containing exactly one `VEVENT`
- The server requires `UID`, `DTSTART`, and `SUMMARY`
- The event is normalized and persisted as a standalone VCALENDAR resource

## Testing

```bash
npm test
```