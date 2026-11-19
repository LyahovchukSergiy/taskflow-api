import { NestFactory } from '@nestjs/core';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { logLevelsFrom } from './common/logging/log-levels';
import { Environment, EnvironmentVariables } from './config/env.validation';

async function bootstrap(): Promise<void> {
  // Hold startup logs until our logger is configured below, so every line
  // has one format. The logger needs ConfigService, which exists only after
  // the app is created.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  // Without it Nest ignores SIGINT/SIGTERM (Ctrl+C, docker stop, Render deploys)
  // and never calls onModuleDestroy, so PrismaService would not close its pool.
  app.enableShutdownHooks();

  // `true` marks the config as validated, so `get` returns `number`, not `number | undefined`.
  const config =
    app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);

  // One logger for the whole app: every `new Logger('...')` writes through it.
  app.useLogger(
    new ConsoleLogger({
      // Machines (Docker, Render) read JSON; humans read text in development.
      json: config.get('NODE_ENV', { infer: true }) === Environment.Production,
      // Text mode: print objects on one line instead of a multi-line "ladder".
      compact: true,
      // JSON mode only: put `logger.log('msg', { requestId, ... })` fields at
      // the root of the record, so a log service can filter by them directly.
      flattenParams: true,
      // Second line of defence: the request log is an allowlist and never
      // contains these keys, but any object logged later is masked too.
      redact: ['password', 'accessToken', 'authorization'],
      logLevels: logLevelsFrom(config.get('LOG_LEVEL', { infer: true })),
    }),
  );

  // OpenAPI document generated from controllers and DTOs.
  // UI: /docs, raw JSON: /docs-json. Lives here, not in AppModule, so e2e tests
  // (which boot AppModule without main.ts) do not build it.
  // Routes are registered straight on Express before init, so they bypass the
  // JWT guard and the request logging middleware.
  const swaggerConfig = new DocumentBuilder()
    .setTitle('TaskFlow API')
    .setDescription('Learning project: JWT auth and CRUD of own tasks')
    .setVersion('0.1')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, swaggerConfig),
  );

  const port = config.get('PORT', { infer: true });
  await app.listen(port);

  Logger.log(
    `TaskFlow API is running on http://localhost:${port}`,
    'Bootstrap',
  );
}

void bootstrap();
