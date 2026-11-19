// From @nestjs/swagger, not @nestjs/mapped-types: it also copies the Swagger metadata.
import { PartialType } from '@nestjs/swagger';
import { CreateTaskDto } from './create-task.dto';

/**
 * Body of PATCH /tasks/:id: every CreateTaskDto field becomes optional.
 * skipNullProperties: false keeps null validated, so {"title": null} is a 400
 * (a plain PartialType adds @IsOptional(), which lets null through to Prisma: 500).
 * description may still be null (its own @IsOptional()): that clears it.
 */
export class UpdateTaskDto extends PartialType(CreateTaskDto, {
  skipNullProperties: false,
}) {}
