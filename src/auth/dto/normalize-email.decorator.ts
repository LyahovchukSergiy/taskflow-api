import { Transform } from 'class-transformer';

/**
 * Trims and lower-cases an email before validation, so `Alice@Example.com`
 * and `alice@example.com` are the same user.
 *
 * `value` is typed `unknown` (class-transformer gives `any`): non-strings are
 * passed through untouched and rejected later by `@IsEmail()`.
 */
export const NormalizeEmail = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );
