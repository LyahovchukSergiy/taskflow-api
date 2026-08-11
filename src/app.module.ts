import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    // Читає .env і робить змінні доступними в усьому застосунку.
    // Валідація змінних середовища — наступний крок (дедлайн 31.08).
    ConfigModule.forRoot({ isGlobal: true }),
    HealthModule,
  ],
})
export class AppModule {}
