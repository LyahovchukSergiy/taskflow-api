import { ValidateIf } from 'class-validator';

/**
 * Skips validation only when the field is absent. Unlike `@IsOptional()`, `null`
 * is still validated (and rejected): for NOT NULL columns such as `status`.
 * Without it `null` reaches Prisma, which throws a `PrismaClientValidationError`
 * that our filter does not map, so the client would get a 500 instead of a 400.
 */
export const IfPresent = () =>
  ValidateIf((_object, value: unknown) => value !== undefined);
