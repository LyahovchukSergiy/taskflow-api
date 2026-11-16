import { Module, ValidationPipe } from '@nestjs/common';
import type { MiddlewareConsumer, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { RequestLoggingMiddleware } from './common/logging/request-logging.middleware';
import { validateEnv } from './config/env.validation';
import { HealthModule } from './health/health.module';
import { TasksModule } from './tasks/tasks.module';

@Module({
  imports: [
    // Loads .env and validates it at startup; invalid config aborts bootstrap.
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    HealthModule,
    // Brings UsersModule -> PrismaModule, so the database is still checked at startup.
    AuthModule,
    TasksModule,
  ],
  providers: [
    {
      // Registered as a provider, not with app.useGlobalPipes() in main.ts:
      // e2e tests build the app from AppModule without running main.ts and
      // must validate requests exactly like the real app.
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true, // strip properties without validation decorators
        forbidNonWhitelisted: true, // ...and reject the request instead of stripping silently
        transform: true, // hand DTO instances to handlers and run @Transform
      }),
    },
    {
      // Same reason as APP_PIPE: e2e tests must map Prisma errors too.
      // useClass (not useValue: new ...) lets Nest inject the HTTP adapter
      // that BaseExceptionFilter needs to write the response.
      provide: APP_FILTER,
      useClass: PrismaExceptionFilter,
    },
  ],
})
export class AppModule implements NestModule {
  // Middleware has no APP_* token; this is its AppModule-level registration,
  // so e2e tests (which skip main.ts) log requests like the real app.
  configure(consumer: MiddlewareConsumer): void {
    // Every route, including /health and unknown paths.
    consumer.apply(RequestLoggingMiddleware).forRoutes('*');
  }
}
