import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { HealthService } from './health.service';
import type { HealthStatus } from './health.service';

// Deploy healthchecks (Render, Docker) call this without a token.
@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  /** Liveness check: 200 while the API process is up. */
  @Get()
  check(): HealthStatus {
    return this.healthService.check();
  }
}
