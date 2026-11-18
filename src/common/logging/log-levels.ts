import type { LogLevel } from '@nestjs/common';

/**
 * Nest log levels, most severe first. `LOG_LEVEL` picks a cut-off in this list.
 *
 * Nest keeps a similar list internally, but does not export it and orders it
 * the other way round, so the order the app relies on is defined here.
 */
export const LOG_LEVEL_ORDER = [
  'fatal',
  'error',
  'warn',
  'log',
  'debug',
  'verbose',
] as const satisfies readonly LogLevel[];

/**
 * Turns a threshold into the list `ConsoleLogger` expects.
 *
 * @param level - Most verbose level that is still printed.
 * @returns The level itself and every more severe level.
 * @example logLevelsFrom('warn') // ['fatal', 'error', 'warn']
 */
export function logLevelsFrom(level: LogLevel): LogLevel[] {
  return LOG_LEVEL_ORDER.slice(0, LOG_LEVEL_ORDER.indexOf(level) + 1);
}
