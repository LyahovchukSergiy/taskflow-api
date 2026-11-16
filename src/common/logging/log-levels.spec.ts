import { logLevelsFrom } from './log-levels';

describe('logLevelsFrom', () => {
  it('keeps the chosen level and everything more severe', () => {
    expect(logLevelsFrom('log')).toEqual(['fatal', 'error', 'warn', 'log']);
  });

  it('keeps only fatal for the strictest threshold', () => {
    expect(logLevelsFrom('fatal')).toEqual(['fatal']);
  });

  it('keeps all six levels for verbose', () => {
    expect(logLevelsFrom('verbose')).toEqual([
      'fatal',
      'error',
      'warn',
      'log',
      'debug',
      'verbose',
    ]);
  });
});
