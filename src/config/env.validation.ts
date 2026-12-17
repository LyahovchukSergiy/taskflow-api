import type { LogLevel } from '@nestjs/common';
import { Expose, plainToInstance } from 'class-transformer';
import {
  validateSync,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Min,
  MinLength,
  Max,
} from 'class-validator';
import { LOG_LEVEL_ORDER } from '../common/logging/log-levels';

/** Runtime environment the application is started in. */
export enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

/**
 * Environment variables the application relies on.
 *
 * Field initializers act as defaults when a variable is not set.
 */
export class EnvironmentVariables {
  @IsEnum(Environment)
  @Expose()
  NODE_ENV: Environment = Environment.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  @Expose()
  PORT: number = 3000;

  /**
   * PostgreSQL connection string for `PrismaService`.
   *
   * Required and without a default: there is no "default" database. `!` is
   * safe here because `validateEnv` rejects the config when the value is missing.
   */
  @IsUrl({
    protocols: ['postgresql', 'postgres'],
    require_protocol: true,
    // Allow hosts without a TLD: `localhost` now, the compose service `db` later.
    require_tld: false,
  })
  @Expose()
  DATABASE_URL!: string;

  /**
   * HMAC key for signing and verifying access tokens (HS256).
   *
   * Required and without a default, like `DATABASE_URL`: a short or guessable
   * key lets anyone forge tokens offline. Generate with `openssl rand -hex 32`.
   */
  @IsString()
  @MinLength(32)
  @Expose()
  JWT_SECRET!: string;

  /**
   * Access token lifetime in seconds.
   *
   * A number, not "1h": jsonwebtoken types `expiresIn` as `StringValue | number`,
   * and a plain string from the config fails to compile under `strict`.
   */
  @IsInt()
  @Min(60)
  @Expose()
  JWT_EXPIRES_IN_SECONDS: number = 3600;

  /**
   * Most verbose log level that is still printed; see `logLevelsFrom()`.
   *
   * Validated against the list instead of passed through: a typo such as
   * `wran` must stop startup, not leave the logger silently misconfigured.
   */
  @IsIn(LOG_LEVEL_ORDER)
  @Expose()
  LOG_LEVEL: LogLevel = 'log';

  /**
   * Git commit of the running build. Render sets it on every deploy; locally
   * and in tests it is absent.
   *
   * `GET /health` returns it, so the deploy workflow can wait until exactly
   * this commit is live, and anyone can see which version serves requests,
   * also after a rollback.
   */
  @IsOptional()
  @Matches(/^[0-9a-f]{7,40}$/)
  @Expose()
  RENDER_GIT_COMMIT?: string;
}

/**
 * Validates environment variables at application startup.
 *
 * Called by `ConfigModule` with `.env` values merged with `process.env`, so
 * `config` also contains system variables (PATH, HOME, ...).
 *
 * Only the returned object is copied from `.env` into `process.env`. Because
 * the result keeps `@Expose()` fields only, a variable that exists in `.env`
 * but is not declared in `EnvironmentVariables` is invisible everywhere:
 * neither `ConfigService` nor `process.env` will have it. Every new variable
 * must therefore be declared in the class. System variables are not affected:
 * they were in `process.env` before validation and stay there.
 *
 * @param config - Raw variables; all values arrive as strings.
 * @returns Typed config with defaults applied and values converted.
 * @throws Error if any variable is invalid, which aborts startup.
 */
export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    // Env values are strings; convert them to the field types (e.g. PORT -> number).
    enableImplicitConversion: true,
    // Keep only @Expose() fields: the result holds declared variables only
    // (see the note above on what this means for undeclared .env variables).
    excludeExtraneousValues: true,
    // Do not overwrite field defaults with undefined for unset variables.
    exposeUnsetFields: false,
  });

  const errors = validateSync(validatedConfig);

  if (errors.length > 0) {
    throw new Error(`Validation failed for env: ${errors.join(', ')}`);
  }

  return validatedConfig;
}
