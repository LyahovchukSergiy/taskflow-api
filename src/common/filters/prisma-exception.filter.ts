import {
  ArgumentsHost,
  Catch,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '../../generated/prisma/client';

/**
 * Maps known Prisma errors to HTTP errors.
 *
 * Extends BaseExceptionFilter so that the response is written by Nest's default
 * handler: same JSON shape as any other HttpException, and unknown codes still
 * end up as 500 with a logged stack trace (a bug we want to see, not hide).
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter extends BaseExceptionFilter {
  catch(
    exception: Prisma.PrismaClientKnownRequestError,
    host: ArgumentsHost,
  ): void {
    switch (exception.code) {
      // A record required by update/delete was not found (or belongs to someone else).
      case 'P2025':
        super.catch(new NotFoundException('Resource not found'), host);
        return;
      // Unique constraint violation.
      case 'P2002':
        super.catch(new ConflictException('Resource already exists'), host);
        return;
      default:
        super.catch(exception, host);
    }
  }
}
