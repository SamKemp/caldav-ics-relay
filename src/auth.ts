import crypto from 'node:crypto';

import type { NextFunction, Request, Response } from 'express';

import type { Config } from './types';

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function parseBasicAuthHeader(headerValue?: string): { username: string; password: string } | null {
  if (!headerValue || !headerValue.startsWith('Basic ')) {
    return null;
  }

  const decoded = Buffer.from(headerValue.slice(6), 'base64').toString('utf8');
  const separatorIndex = decoded.indexOf(':');
  if (separatorIndex === -1) {
    return null;
  }

  return {
    username: decoded.slice(0, separatorIndex),
    password: decoded.slice(separatorIndex + 1)
  };
}

export function basicAuth(config: Config) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const credentials = parseBasicAuthHeader(request.header('authorization'));

    if (
      credentials &&
      safeEqual(credentials.username, config.caldavUsername) &&
      safeEqual(credentials.password, config.caldavPassword)
    ) {
      next();
      return;
    }

    response.setHeader('WWW-Authenticate', 'Basic realm="caldav-ics-relay"');
    response.status(401).send('Authentication required');
  };
}

export function requirePublicToken(config: Config) {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (!config.icsPublicToken) {
      next();
      return;
    }

    if (request.query.token === config.icsPublicToken) {
      next();
      return;
    }

    response.status(403).send('Invalid token');
  };
}