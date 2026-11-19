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

/** Body of POST /tasks. `ownerId` is deliberately absent: it comes from the token. */
export class CreateTaskDto {
  // Whitespace-only titles are rejected: trimmed to "" before @IsNotEmpty runs.
  @Trim()
  @IsString()
  @IsNotEmpty()
  // The column is `text` (no DB limit); the API sets one to keep payloads sane.
  @MaxLength(200)
  title!: string;

  // Optional, but if sent it must have content: "" and "   " are rejected too.
  // null is allowed on purpose (nullable column): on PATCH it clears the description.
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  description?: string | null;

  // Omitted -> the DB default (TODO) applies. null -> 400 (NOT NULL column):
  // @IsOptional() would let it through to Prisma and the client would get a 500.
  @IfPresent()
  @IsEnum(TaskStatus)
  status?: TaskStatus;
}
