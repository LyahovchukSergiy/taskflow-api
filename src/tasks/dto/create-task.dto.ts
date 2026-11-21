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
// `/** */` above a field becomes its Swagger description (CLI plugin, introspectComments):
// written for API users. Developer notes are `//` BELOW it, never above: the plugin
// expects the field's text to start with `/**`. Multi-word @example values need
// quotes, otherwise the plugin silently drops them.
export class CreateTaskDto {
  /**
   * Short task name shown in lists. Surrounding spaces are trimmed.
   * @example "Buy milk"
   */
  // Whitespace-only titles are rejected: trimmed to "" before @IsNotEmpty runs.
  @Trim()
  @IsString()
  @IsNotEmpty()
  // The column is `text` (no DB limit); the API sets one to keep payloads sane.
  @MaxLength(200)
  title!: string;

  /**
   * Optional details. Send null to clear them.
   * @example "2 liters, lactose-free"
   */
  // Optional, but if sent it must have content: "" and "   " are rejected too.
  // null is allowed on purpose (nullable column): on PATCH it clears the description.
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  description?: string | null;

  /** Defaults to TODO when omitted. */
  // null -> 400 (NOT NULL column): @IsOptional() would let it through to Prisma
  // and the client would get a 500.
  @IfPresent()
  @IsEnum(TaskStatus)
  status?: TaskStatus;
}
