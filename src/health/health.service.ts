import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../config/env.validation';

export interface HealthStatus {
  status: 'ok';
  /** Git commit of the running build; `null` outside Render. */
  commit: string | null;
  uptimeSeconds: number;
  timestamp: string;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  check(): HealthStatus {
    return {
      status: 'ok',
      commit: this.config.get('RENDER_GIT_COMMIT', { infer: true }) ?? null,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
