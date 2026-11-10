import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { validateEnv } from './config/env.validation';

@Module({
  imports: [
    // Loads .env and validates it at startup; invalid config aborts bootstrap.
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    HealthModule,
    // Temporary: no feature module uses the database yet, and without an import
    // Nest never creates PrismaService. Moves to TasksModule at the CRUD stage.
    PrismaModule,
  ],
})
export class AppModule {}
