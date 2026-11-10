import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { EnvironmentVariables } from './config/env.validation';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  // Without it Nest ignores SIGINT/SIGTERM (Ctrl+C, docker stop, Render deploys)
  // and never calls onModuleDestroy, so PrismaService would not close its pool.
  app.enableShutdownHooks();

  // `true` marks the config as validated, so `get` returns `number`, not `number | undefined`.
  const config =
    app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  const port = config.get('PORT', { infer: true });
  await app.listen(port);

  Logger.log(
    `TaskFlow API is running on http://localhost:${port}`,
    'Bootstrap',
  );
}

void bootstrap();
