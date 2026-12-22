import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { EnvironmentVariables } from '../config/env.validation';
import { PrismaClient } from '../generated/prisma/client';

/**
 * Prisma Client registered in Nest DI: one instance and one connection pool
 * for the whole application.
 *
 * Other services get it through the constructor and call `this.prisma.task...`.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(config: ConfigService<EnvironmentVariables, true>) {
    // `this` is not available before super(), so the adapter is built first.
    const adapter = new PrismaPg({
      connectionString: config.get('DATABASE_URL', { infer: true }),
      // pg waits for a connection forever by default. A bounded wait turns an
      // unreachable database into a startup error instead of a hung deploy;
      // 10 s also covers a Neon compute waking up from scale-to-zero.
      connectionTimeoutMillis: 10_000,
    });
    super({ adapter });
  }

  /** Checks the database at startup: an unreachable one aborts bootstrap (fail fast). */
  async onModuleInit(): Promise<void> {
    await this.$connect();
    // With a driver adapter, $connect() alone opens no connection: the pg pool is lazy.
    // A real query makes a wrong URL, password or a stopped container fail right here.
    await this.$queryRaw`SELECT 1`;
  }

  /** Closes the pool on shutdown; requires `app.enableShutdownHooks()` in main.ts. */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
