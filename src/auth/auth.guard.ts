import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import type { AuthenticatedRequest, JwtPayload } from './auth.types';
import { IS_PUBLIC_KEY } from './public.decorator';

/**
 * Global guard: every route needs a valid Bearer token unless marked `@Public()`.
 *
 * Runs after middleware and before pipes, so a request without a token gets
 * 401 before its body is even validated. Does not touch the database: the
 * signature and `exp` are checked with JWT_SECRET alone.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // @Public() may sit on the handler or on the whole controller; the handler wins.
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedException();
    }

    try {
      // Checks the signature with JWT_SECRET and the `exp` claim.
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token);
      (request as AuthenticatedRequest).user = {
        id: payload.sub,
        email: payload.email,
      };
    } catch {
      // Expired, malformed or forged: the same bare 401 in every case, so the
      // response gives no hint about what exactly to forge.
      throw new UnauthorizedException();
    }

    return true;
  }
}

/** Returns the token from `Authorization: Bearer <token>`, or undefined. */
function extractBearerToken(request: Request): string | undefined {
  const [type, token] = request.headers.authorization?.split(' ') ?? [];
  return type === 'Bearer' ? token : undefined;
}
