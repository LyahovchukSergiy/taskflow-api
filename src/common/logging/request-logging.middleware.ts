import { Injectable, Logger } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

const REQUEST_ID_HEADER = 'X-Request-Id';

// Incoming ids are untrusted: short, no spaces or newlines (prevents log injection).
const VALID_REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * Assigns a request ID and writes one log line per HTTP request.
 *
 * Logs an allowlist of fields only. Body, headers (except the incoming
 * request ID) and query string are never read here, so passwords and
 * tokens cannot reach the logs.
 */
@Injectable()
export class RequestLoggingMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: Request, res: Response, next: NextFunction): void {
    // Reuse the client's id when it is safe, so client and server logs match.
    const incoming = req.get(REQUEST_ID_HEADER);
    const requestId =
      incoming !== undefined && VALID_REQUEST_ID.test(incoming)
        ? incoming
        : randomUUID();
    res.setHeader(REQUEST_ID_HEADER, requestId);

    // Monotonic clock: unaffected by system time changes.
    const start = process.hrtime.bigint();

    // Status and duration are known only when the response has been sent,
    // whoever produced it: controller, guard (401), pipe (400) or filter (404/500).
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      const entry = {
        requestId,
        method: req.method,
        // Drop the query string: it may carry secrets (?token=...).
        path: req.originalUrl.split('?')[0],
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 10) / 10,
      };

      // 5xx is our failure, 4xx is a client mistake, anything else is normal.
      if (res.statusCode >= 500) {
        this.logger.error('request completed', entry);
      } else if (res.statusCode >= 400) {
        this.logger.warn('request completed', entry);
      } else {
        this.logger.log('request completed', entry);
      }
    });

    next();
  }
}
