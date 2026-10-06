// Nest loads this polyfill at runtime; a plain unit test must load it itself.
import 'reflect-metadata';
import { Environment, validateEnv } from './env.validation';

describe('validateEnv', () => {
  it('applies defaults when variables are not set', () => {
    const config = validateEnv({});

    expect(config.NODE_ENV).toBe(Environment.Development);
    expect(config.PORT).toBe(3000);
  });

  it('converts string values to field types', () => {
    const config = validateEnv({ NODE_ENV: 'production', PORT: '8080' });

    expect(config.NODE_ENV).toBe(Environment.Production);
    expect(config.PORT).toBe(8080);
  });

  it('drops variables that are not declared in EnvironmentVariables', () => {
    const config = validateEnv({ PORT: '3000', PATH: '/usr/bin', SECRET: 'x' });

    expect(Object.keys(config).sort()).toEqual(['NODE_ENV', 'PORT']);
  });

  it.each([
    ['PORT is not a number', { PORT: 'abc' }, /PORT/],
    ['PORT is out of range', { PORT: '70000' }, /PORT/],
    ['PORT is zero', { PORT: '0' }, /PORT/],
    ['NODE_ENV is unknown', { NODE_ENV: 'banana' }, /NODE_ENV/],
  ])('throws when %s', (_case, input, message) => {
    expect(() => validateEnv(input)).toThrow(message);
  });
});
