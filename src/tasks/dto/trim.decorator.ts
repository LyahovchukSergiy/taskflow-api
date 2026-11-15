import { Transform } from 'class-transformer';

/**
 * Trims a string before validation, so `"   "` becomes `""` and is rejected
 * by `@IsNotEmpty()`.
 *
 * `value` is typed `unknown` (class-transformer gives `any`): non-strings are
 * passed through untouched and rejected later by `@IsString()`.
 */
export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
