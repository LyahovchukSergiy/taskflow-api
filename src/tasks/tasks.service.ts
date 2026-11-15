import { Injectable, NotFoundException } from '@nestjs/common';
import type { Task } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';

/**
 * Task persistence scoped to an owner.
 *
 * Every method takes `ownerId` first and puts it into the query itself, so a task
 * of another user is indistinguishable from a missing one (404, never 403).
 */
@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(ownerId: number): Promise<Task[]> {
    return this.prisma.task.findMany({
      where: { ownerId },
      orderBy: { id: 'asc' },
    });
  }

  async findOne(ownerId: number, id: number): Promise<Task> {
    // findFirst, not findUnique: the filter mixes the unique id with a plain column.
    const task = await this.prisma.task.findFirst({ where: { id, ownerId } });
    if (!task) {
      throw new NotFoundException('Task not found');
    }
    return task;
  }

  create(ownerId: number, dto: CreateTaskDto): Promise<Task> {
    // ownerId goes last: even if a future DTO change let it into `dto`, the token wins.
    return this.prisma.task.create({ data: { ...dto, ownerId } });
  }

  update(ownerId: number, id: number, dto: UpdateTaskDto): Promise<Task> {
    // Unique id + owner in one atomic query. No match -> Prisma P2025 -> 404 (PrismaExceptionFilter).
    return this.prisma.task.update({ where: { id, ownerId }, data: dto });
  }

  async remove(ownerId: number, id: number): Promise<void> {
    await this.prisma.task.delete({ where: { id, ownerId } });
  }
}
