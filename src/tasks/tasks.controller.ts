import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import type { Task } from '../generated/prisma/client';
// DTOs are runtime classes: a type-only import would erase them and silently disable validation.
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { TasksService } from './tasks.service';

/** CRUD for the caller's own tasks. Protected by the global AuthGuard (no @Public). */
// Method `/** */` comments are Swagger summaries: see the note in AuthController.
@ApiTags('tasks')
// Docs only: tells Swagger UI to send the token. Access is decided by AuthGuard.
@ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  /** List own tasks. */
  @Get()
  findAll(@CurrentUser() user: AuthUser): Promise<Task[]> {
    return this.tasksService.findAll(user.id);
  }

  /** Get one own task. Another user's task is a 404. */
  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<Task> {
    return this.tasksService.findOne(user.id, id);
  }

  /** Create a task owned by the caller. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateTaskDto,
  ): Promise<Task> {
    return this.tasksService.create(user.id, dto);
  }

  /** Change some fields of an own task; omitted fields stay as they are. */
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateTaskDto,
  ): Promise<Task> {
    return this.tasksService.update(user.id, id, dto);
  }

  /** Delete an own task. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseIntPipe) id: number,
  ): Promise<void> {
    return this.tasksService.remove(user.id, id);
  }
}
