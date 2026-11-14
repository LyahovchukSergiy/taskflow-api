import { Injectable } from '@nestjs/common';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Data access for the `users` table: the only place that queries it.
 *
 * Knows nothing about passwords or tokens: hashing and verification belong
 * to `AuthService`, this service only stores and finds rows.
 */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Expects an already normalized (trimmed, lower-cased) email. */
  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  /**
   * Inserts a new user.
   *
   * @throws Prisma `P2002` if the email is taken (unique index on `email`);
   * `AuthService` maps it to HTTP 409.
   */
  create(data: { email: string; passwordHash: string }): Promise<User> {
    return this.prisma.user.create({ data });
  }
}
