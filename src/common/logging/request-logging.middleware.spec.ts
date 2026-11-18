import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RequestLoggingMiddleware } from './request-logging.middleware';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Just enough of an Express request for the middleware, plus the secrets a real
 * login request carries: if the middleware ever logs body, headers or query,
 * the exact log assertion below fails.
 */
function fakeReq(headers: Record<string, string> = {}): Request {
  const allHeaders: Record<string, string> = {
    authorization: 'Bearer secret.jwt.token',
    ...headers,
  };
  return {
    method: 'POST',
    originalUrl: '/auth/login?debug=1',
    body: { email: 'alice@example.com', password: 'secret-password' },
    query: { debug: '1' },
    headers: allHeaders,
    // Express looks headers up case-insensitively; Node stores them lower-cased.
    get: (name: string) => allHeaders[name.toLowerCase()],
  } as unknown as Request;
}

/** A response is an EventEmitter, so the test can fire `finish` itself. */
function fakeRes(statusCode = 200) {
  return Object.assign(new EventEmitter(), {
    statusCode,
    setHeader: jest.fn(),
  });
}

describe('RequestLoggingMiddleware', () => {
  const middleware = new RequestLoggingMiddleware();
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    // `new Logger('HTTP')` inside the middleware shares this prototype:
    // the spies record its calls and keep the test output clean.
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => jest.restoreAllMocks());

  it('reuses a valid incoming X-Request-Id in the header and the log', () => {
    const res = fakeRes();
    const next = jest.fn();

    middleware.use(
      fakeReq({ 'x-request-id': 'abc-123' }),
      res as unknown as Response,
      next,
    );
    res.emit('finish');

    expect(res.setHeader).toHaveBeenCalledWith('X-Request-Id', 'abc-123');
    expect(logSpy).toHaveBeenCalledWith(
      'request completed',
      expect.objectContaining({ requestId: 'abc-123' }),
    );
    expect(next).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['is missing', {}],
    ['contains a newline', { 'x-request-id': 'bad id\nINJECTED' }],
    ['is longer than 64 characters', { 'x-request-id': 'a'.repeat(65) }],
  ])('generates a UUID when the incoming id %s', (_case, headers) => {
    const res = fakeRes();

    middleware.use(fakeReq(headers), res as unknown as Response, jest.fn());

    expect(res.setHeader).toHaveBeenCalledWith(
      'X-Request-Id',
      expect.stringMatching(UUID),
    );
  });

  it('logs only the allowlisted fields on finish', () => {
    const res = fakeRes(201);

    middleware.use(fakeReq(), res as unknown as Response, jest.fn());

    // Nothing is logged before the response is sent: the status is unknown yet.
    expect(logSpy).not.toHaveBeenCalled();

    res.emit('finish');

    // Strict: also fails on an extra key whose value is `undefined`,
    // which `toHaveBeenCalledWith` would silently ignore.
    expect(logSpy.mock.calls).toStrictEqual([
      [
        'request completed',
        {
          requestId: expect.stringMatching(UUID) as unknown,
          method: 'POST',
          path: '/auth/login',
          statusCode: 201,
          durationMs: expect.any(Number) as unknown,
        },
      ],
    ]);
  });

  it.each([
    [200, 'log'],
    [404, 'warn'],
    [500, 'error'],
  ])('logs status %i at %s level', (statusCode, level) => {
    const res = fakeRes(statusCode);

    middleware.use(fakeReq(), res as unknown as Response, jest.fn());
    res.emit('finish');

    const spies = { log: logSpy, warn: warnSpy, error: errorSpy };
    for (const [name, spy] of Object.entries(spies)) {
      expect(spy).toHaveBeenCalledTimes(name === level ? 1 : 0);
    }
  });
});
