import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { TaskStatus } from '../../generated/prisma/client';
import { Trim } from './trim.decorator';

// Skip validation only when the field is absent. Unlike @IsOptional(), null is still
// validated (and rejected), because title and status are NOT NULL columns.
const IfPresent = () =>
  ValidateIf((_object, value: unknown) => value !== undefined);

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
