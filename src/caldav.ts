import type { Request, Response, Router } from 'express';
import express from 'express';

import { basicAuth } from './auth';
import type { Config } from './types';
import { FileStorage } from './storage';

const DAV_NAMESPACE = 'DAV:';
const CALDAV_NAMESPACE = 'urn:ietf:params:xml:ns:caldav';
const CALSERVER_NAMESPACE = 'http://calendarserver.org/ns/';

const CALDAV_ROOT = '/caldav';
const CALENDAR_PATH = '/caldav/calendar/';
const PRINCIPAL_PATH = '/caldav/principals/user/';

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function formatHref(baseUrl: string, path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${normalized}`;
}

function sendXml(response: Response, status: number, body: string): void {
  response.status(status);
  response.setHeader('Content-Type', 'application/xml; charset=utf-8');
  response.send(body);
}

function buildMultiStatus(responses: string[]): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="${DAV_NAMESPACE}" xmlns:c="${CALDAV_NAMESPACE}" xmlns:cs="${CALSERVER_NAMESPACE}">
${responses.join('\n')}
</d:multistatus>`;
}

function buildPropStat(href: string, properties: string): string {
  return `  <d:response>
    <d:href>${xmlEscape(href)}</d:href>
    <d:propstat>
      <d:prop>
${properties}
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>`;
}

function collectionProperties(config: Config): string {
  return `        <d:displayname>${xmlEscape(config.calendarName)}</d:displayname>
        <d:resourcetype>
          <d:collection/>
          <c:calendar/>
        </d:resourcetype>
        <cs:getctag>${Date.now()}</cs:getctag>
        <c:supported-calendar-component-set>
          <c:comp name="VEVENT"/>
        </c:supported-calendar-component-set>`;
}

function principalProperties(config: Config): string {
  return `        <d:displayname>${xmlEscape(config.caldavUsername)}</d:displayname>
        <d:resourcetype>
          <d:principal/>
        </d:resourcetype>
        <c:calendar-home-set>
          <d:href>${xmlEscape(formatHref(config.baseUrl, CALDAV_ROOT))}</d:href>
        </c:calendar-home-set>`;
}

function rootProperties(config: Config): string {
  return `        <d:displayname>${xmlEscape(config.calendarName)}</d:displayname>
        <d:resourcetype>
          <d:collection/>
        </d:resourcetype>
        <d:current-user-principal>
          <d:href>${xmlEscape(formatHref(config.baseUrl, PRINCIPAL_PATH))}</d:href>
        </d:current-user-principal>`;
}

function resourceProperties(resourceUrl: string, etag: string, lastModified: string, calendarData?: string): string {
  const calendarDataNode = calendarData
    ? `        <c:calendar-data>${xmlEscape(calendarData)}</c:calendar-data>\n`
    : '';

  return `        <d:getetag>${xmlEscape(etag)}</d:getetag>
        <d:getlastmodified>${xmlEscape(lastModified)}</d:getlastmodified>
        <d:getcontenttype>text/calendar; charset=utf-8</d:getcontenttype>
        <d:resourcetype/>
${calendarDataNode}        <d:getcontentlength>${calendarData ? Buffer.byteLength(calendarData, 'utf8') : 0}</d:getcontentlength>`;
}

function setCommonDavHeaders(response: Response): void {
  response.setHeader('DAV', '1, 2, calendar-access');
  response.setHeader('Allow', 'OPTIONS, GET, PUT, DELETE, PROPFIND, REPORT');
  response.setHeader('MS-Author-Via', 'DAV');
}

function notFound(response: Response): void {
  response.status(404).send('Not found');
}

function getDepth(request: Request): string {
  return request.header('depth') || '0';
}

function getResourceName(request: Request): string {
  const resourceName = request.params.resourceName;
  return decodeURIComponent(Array.isArray(resourceName) ? resourceName[0] || '' : resourceName || '');
}

function getResourceNameFromPath(request: Request): string {
  const prefix = '/calendar/';
  if (!request.path.startsWith(prefix)) {
    return '';
  }

  return decodeURIComponent(request.path.slice(prefix.length).replace(/\/+$/, ''));
}

export function createCaldavRouter(config: Config, storage: FileStorage): Router {
  const router = express.Router();
  router.use(basicAuth(config));

  router.use((request, response, next) => {
    setCommonDavHeaders(response);
    next();
  });

  router.options(['/', '/calendar', '/calendar/', '/calendar/:resourceName'], (_request, response) => {
    response.status(204).end();
  });

  router.get('/calendar/:resourceName', async (request, response) => {
    const event = await storage.getEventByResource(getResourceName(request));
    if (!event) {
      notFound(response);
      return;
    }

    response.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    response.setHeader('ETag', event.etag);
    response.setHeader('Last-Modified', event.lastModified);
    response.send(event.ics);
  });

  router.put('/calendar/:resourceName', async (request, response) => {
    if (typeof request.body !== 'string' || request.body.trim() === '') {
      response.status(400).send('Expected text/calendar body');
      return;
    }

    try {
      const stored = await storage.putEvent(getResourceName(request), request.body);
      response.setHeader('ETag', stored.etag);
      response.setHeader('Last-Modified', stored.lastModified);
      response.status(stored.created ? 201 : 204).end();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid calendar payload';
      response.status(400).send(message);
    }
  });

  router.delete('/calendar/:resourceName', async (request, response) => {
    const deleted = await storage.deleteEvent(getResourceName(request));
    response.status(deleted ? 204 : 404).end();
  });

  router.use(async (request, response, next) => {
    if (request.method === 'PROPFIND') {
      const path = request.path.endsWith('/') ? request.path : `${request.path}/`;
      const depth = getDepth(request);
      const base = config.baseUrl;

      if (path === '/') {
        const body = buildMultiStatus([
          buildPropStat(formatHref(base, CALDAV_ROOT), rootProperties(config)),
          buildPropStat(formatHref(base, PRINCIPAL_PATH), principalProperties(config)),
          buildPropStat(formatHref(base, CALENDAR_PATH), collectionProperties(config))
        ]);
        sendXml(response, 207, body);
        return;
      }

      if (path === '/calendar/') {
        const responses = [buildPropStat(formatHref(base, CALENDAR_PATH), collectionProperties(config))];
        if (depth === '1') {
          const events = await storage.listEvents();
          for (const event of events) {
            responses.push(
              buildPropStat(
                formatHref(base, `${CALENDAR_PATH}${encodeURIComponent(event.resourceName)}`),
                resourceProperties(
                  formatHref(base, `${CALENDAR_PATH}${encodeURIComponent(event.resourceName)}`),
                  event.etag,
                  event.lastModified
                )
              )
            );
          }
        }

        sendXml(response, 207, buildMultiStatus(responses));
        return;
      }

      if (path.startsWith('/calendar/') && path !== '/calendar/') {
        const event = await storage.getEventByResource(getResourceNameFromPath(request));
        if (!event) {
          notFound(response);
          return;
        }

        const href = formatHref(base, `${CALENDAR_PATH}${encodeURIComponent(event.resourceName)}`);
        sendXml(response, 207, buildMultiStatus([buildPropStat(href, resourceProperties(href, event.etag, event.lastModified, event.ics))]));
        return;
      }

      if (path === '/principals/user/') {
        sendXml(response, 207, buildMultiStatus([buildPropStat(formatHref(base, PRINCIPAL_PATH), principalProperties(config))]));
        return;
      }

      notFound(response);
      return;
    }

    if (request.method === 'REPORT') {
      if (request.path !== '/calendar/' && request.path !== '/calendar') {
        notFound(response);
        return;
      }

      const events = await storage.listEvents();
      const responses = events.map((event) => {
        const href = formatHref(config.baseUrl, `${CALENDAR_PATH}${encodeURIComponent(event.resourceName)}`);
        return buildPropStat(href, resourceProperties(href, event.etag, event.lastModified, event.ics));
      });

      sendXml(response, 207, buildMultiStatus(responses));
      return;
    }

    next();
  });

  router.use((_request, response) => {
    response.status(405).send('Method not allowed');
  });

  return router;
}

export { CALDAV_ROOT, CALENDAR_PATH, PRINCIPAL_PATH };