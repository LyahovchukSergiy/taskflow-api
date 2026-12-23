import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

/** Builds the controller with a fake config that knows only RENDER_GIT_COMMIT. */
async function createController(
  commit: string | undefined,
): Promise<HealthController> {
  const module: TestingModule = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [
      HealthService,
      {
        provide: ConfigService,
        useValue: {
          get: (key: string) => (key === 'RENDER_GIT_COMMIT' ? commit : null),
        },
      },
    ],
  }).compile();

  return module.get<HealthController>(HealthController);
}

describe('HealthController', () => {
  it('повертає статус ok', async () => {
    const controller = await createController(undefined);
    // Deliberately wrong (Goal 2 demo): CI must go red and the ruleset must block the merge.
    expect(controller.check().status).toBe('broken-on-purpose');
  });

  it('повертає uptime як невід’ємне число', async () => {
    const controller = await createController(undefined);
    expect(controller.check().uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('повертає commit, який задав Render', async () => {
    const controller = await createController('3f1c9a2e');
    expect(controller.check().commit).toBe('3f1c9a2e');
  });

  it('повертає commit: null, коли змінної немає (локально, тести)', async () => {
    const controller = await createController(undefined);
    expect(controller.check().commit).toBeNull();
  });
});
