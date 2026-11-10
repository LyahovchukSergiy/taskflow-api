// Nest loads this polyfill at runtime; a plain unit test must load it itself.
import 'reflect-metadata';
import { Environment, validateEnv } from './env.validation';

// Minimal valid config: DATABASE_URL is required, everything else has defaults.
const REQUIRED_ENV = {
  DATABASE_URL: 'postgresql://taskflow:secret@localhost:5432/taskflow',
};

describe('validateEnv', () => {
  it('applies defaults when optional variables are not set', () => {
    const config = validateEnv({ ...REQUIRED_ENV });

    expect(config.NODE_ENV).toBe(Environment.Development);
    expect(config.PORT).toBe(3000);
  });

  it('converts string values to field types', () => {
    const config = validateEnv({
      ...REQUIRED_ENV,
      NODE_ENV: 'production',
      PORT: '8080',
    });

    expect(config.NODE_ENV).toBe(Environment.Production);
    expect(config.PORT).toBe(8080);
  });

  it('drops variables that are not declared in EnvironmentVariables', () => {
    const config = validateEnv({
      ...REQUIRED_ENV,
      PORT: '3000',
      PATH: '/usr/bin',
      SECRET: 'x',
    });

    expect(Object.keys(config).sort()).toEqual([
      'DATABASE_URL',
      'NODE_ENV',
      'PORT',
    ]);
  });

  it.each([
    ['localhost', 'postgresql://taskflow:secret@localhost:5432/taskflow'],
    ['compose service name', 'postgresql://taskflow:secret@db:5432/taskflow'],
    [
      'Neon host with query params',
      'postgresql://user:pass@ep-name-123.eu-central-1.aws.neon.tech/neondb?sslmode=require',
    ],
    ['postgres:// alias', 'postgres://taskflow:secret@localhost:5432/taskflow'],
  ])('accepts DATABASE_URL with %s', (_case, url) => {
    expect(validateEnv({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it.each([
    ['DATABASE_URL is missing', {}, /DATABASE_URL/],
    [
      'DATABASE_URL has a wrong protocol',
      { DATABASE_URL: 'http://localhost:5432/taskflow' },
      /DATABASE_URL/,
    ],
    [
      'DATABASE_URL has no protocol',
      { DATABASE_URL: 'localhost:5432/taskflow' },
      /DATABASE_URL/,
    ],
    ['PORT is not a number', { ...REQUIRED_ENV, PORT: 'abc' }, /PORT/],
    ['PORT is out of range', { ...REQUIRED_ENV, PORT: '70000' }, /PORT/],
    ['PORT is zero', { ...REQUIRED_ENV, PORT: '0' }, /PORT/],
    [
      'NODE_ENV is unknown',
      { ...REQUIRED_ENV, NODE_ENV: 'banana' },
      /NODE_ENV/,
    ],
  ])('throws when %s', (_case, input, message) => {
    expect(() => validateEnv(input)).toThrow(message);
  });

  it('does not leak the DATABASE_URL value into the error message', () => {
    const run = () =>
      validateEnv({ DATABASE_URL: 'http://user:TOP_SECRET@localhost/db' });

    // It must fail, but the message names the variable, not its value (the password).
    expect(run).toThrow(/DATABASE_URL/);
    expect(run).not.toThrow(/TOP_SECRET/);
  });
});
