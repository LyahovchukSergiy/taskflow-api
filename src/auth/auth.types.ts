import type { Request } from 'express';
import type { User } from '../generated/prisma/client';

/**
 * Claims we put into the access token. `sub` (subject) is the user id.
 *
 * The payload is signed, not encrypted: anyone holding the token can read it,
 * so it carries nothing the token owner may not see.
 */
export interface JwtPayload {
  sub: number;
  email: string;
}

/** The authenticated user that `AuthGuard` attaches to the request. */
export interface AuthUser {
  id: number;
  email: string;
}

/**
 * An Express request after `AuthGuard` has run.
 *
 * Express has no `user` field; an explicit type is used instead of a global
 * augmentation of Express types, so it is visible where `user` comes from.
 */
export type AuthenticatedRequest = Request & { user: AuthUser };

/** User fields that may leave the API. Never includes `passwordHash`. */
export type PublicUser = Pick<User, 'id' | 'email' | 'createdAt'>;
