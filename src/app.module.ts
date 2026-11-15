import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_PIPE } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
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
  ],
})
export class AppModule {}
