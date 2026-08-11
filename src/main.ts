import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  Logger.log(
    `TaskFlow API is running on http://localhost:${port}`,
    'Bootstrap',
  );
}

void bootstrap();
