import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateTaskDto } from './dto/create-task.dto';
import { TasksService } from './tasks.service';

describe('TasksService', () => {
  // Only the methods the service uses; no database is involved.
  const prisma = {
    task: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
  let service: TasksService;

  beforeEach(async () => {
    // reset, not clear: also drops mockResolvedValue left by a previous test.
    jest.resetAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [TasksService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(TasksService);
  });

  it('findOne queries by id together with the owner', async () => {
    prisma.task.findFirst.mockResolvedValue({ id: 7, ownerId: 1 });
    await service.findOne(1, 7);
    expect(prisma.task.findFirst).toHaveBeenCalledWith({
      where: { id: 7, ownerId: 1 },
    });
  });

  it('findOne throws NotFoundException for a missing or foreign task', async () => {
    prisma.task.findFirst.mockResolvedValue(null);
    await expect(service.findOne(1, 7)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('create takes ownerId from the argument, not from the DTO', async () => {
    // The pipe would reject ownerId in the body; this checks the second line of defence.
    const dto = { title: 'Buy milk', ownerId: 2 } as CreateTaskDto;
    await service.create(1, dto);
    expect(prisma.task.create).toHaveBeenCalledWith({
      data: { title: 'Buy milk', ownerId: 1 },
    });
  });

  it('update scopes the query to the owner', async () => {
    await service.update(1, 7, { status: 'DONE' });
    expect(prisma.task.update).toHaveBeenCalledWith({
      where: { id: 7, ownerId: 1 },
      data: { status: 'DONE' },
    });
  });

  it('remove scopes the query to the owner', async () => {
    await service.remove(1, 7);
    expect(prisma.task.delete).toHaveBeenCalledWith({
      where: { id: 7, ownerId: 1 },
    });
  });
});
