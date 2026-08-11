import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  let controller: HealthController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [HealthService],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('повертає статус ok', () => {
    expect(controller.check().status).toBe('ok');
  });

  it('повертає uptime як невід’ємне число', () => {
    expect(controller.check().uptimeSeconds).toBeGreaterThanOrEqual(0);
  });
});
