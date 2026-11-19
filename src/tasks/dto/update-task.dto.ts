import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { TaskStatus } from '../../generated/prisma/client';
import { IfPresent } from './if-present.decorator';
import { Trim } from './trim.decorator';

/**
 * Body of PATCH /tasks/:id: every field is optional.
 * Written by hand until @nestjs/swagger arrives at stage 7 (then: PartialType).
 */
export class UpdateTaskDto {
  @IfPresent()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  // null is allowed here on purpose: it clears the description.
  // "" and "   " are not: an empty description is spelled null.
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  description?: string | null;

  @IfPresent()
  @IsEnum(TaskStatus)
  status?: TaskStatus;
}
