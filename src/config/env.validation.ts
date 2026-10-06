import { Expose, plainToInstance } from 'class-transformer';
import { validateSync, IsEnum, IsInt, Min, Max } from 'class-validator';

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
