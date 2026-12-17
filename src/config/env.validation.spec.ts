// Nest loads this polyfill at runtime; a plain unit test must load it itself.
import 'reflect-metadata';
import { Environment, validateEnv } from './env.validation';

const VALID_DATABASE_URL =
  'postgresql://taskflow:secret@localhost:5432/taskflow';
const VALID_JWT_SECRET = 'a'.repeat(32);

// Minimal valid config: only the required variables, everything else has defaults.
const REQUIRED_ENV = {
  DATABASE_URL: VALID_DATABASE_URL,
  JWT_SECRET: VALID_JWT_SECRET,
};

describe('validateEnv', () => {
  it('applies defaults when optional variables are not set', () => {
    const config = validateEnv({ ...REQUIRED_ENV });

    expect(config.NODE_ENV).toBe(Environment.Development);
    expect(config.PORT).toBe(3000);
    expect(config.JWT_EXPIRES_IN_SECONDS).toBe(3600);
    expect(config.LOG_LEVEL).toBe('log');
  });

  it('converts string values to field types', () => {
    const config = validateEnv({
      ...REQUIRED_ENV,
      NODE_ENV: 'production',
      PORT: '8080',
      JWT_EXPIRES_IN_SECONDS: '120',
      LOG_LEVEL: 'debug',
    });

    expect(config.NODE_ENV).toBe(Environment.Production);
    expect(config.PORT).toBe(8080);
    expect(config.JWT_EXPIRES_IN_SECONDS).toBe(120);
    expect(config.LOG_LEVEL).toBe('debug');
  });

  it('drops variables that are not declared in EnvironmentVariables', () => {
    const config = validateEnv({
      ...REQUIRED_ENV,
      PORT: '3000',
      PATH: '/usr/bin',
      SECRET: 'x',
      // A typo in the name is not an error: the value is silently ignored
      // and the default (3600) is used instead.
      JWT_EXPIRES_IN: '60',
    });

    expect(Object.keys(config).sort()).toEqual([
      'DATABASE_URL',
      'JWT_EXPIRES_IN_SECONDS',
      'JWT_SECRET',
      'LOG_LEVEL',
      'NODE_ENV',
      'PORT',
      // Declared but optional: the key exists with `undefined` (class field
      // semantics); ConfigModule copies only string values to process.env.
      'RENDER_GIT_COMMIT',
    ]);
    expect(config.RENDER_GIT_COMMIT).toBeUndefined();
    expect(config.JWT_EXPIRES_IN_SECONDS).toBe(3600);
  });

  it.each([
    ['localhost', 'postgresql://taskflow:secret@localhost:5432/taskflow'],
    ['compose service name', 'postgresql://taskflow:secret@db:5432/taskflow'],
    [
      'Neon host with query params',
      'postgresql://user:pass@ep-name-123.eu-central-1.aws.neon.tech/neondb?sslmode=require',
    ],
    [
      'Neon pooled host with sslmode=verify-full',
      'postgresql://user:pass@ep-name-123-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=verify-full',
    ],
    ['postgres:// alias', 'postgres://taskflow:secret@localhost:5432/taskflow'],
  ])('accepts DATABASE_URL with %s', (_case, url) => {
    expect(
      validateEnv({ ...REQUIRED_ENV, DATABASE_URL: url }).DATABASE_URL,
    ).toBe(url);
  });

  it.each([
    [
      'DATABASE_URL is missing',
      { JWT_SECRET: VALID_JWT_SECRET },
      /DATABASE_URL/,
    ],
    [
      'DATABASE_URL has a wrong protocol',
      { ...REQUIRED_ENV, DATABASE_URL: 'http://localhost:5432/taskflow' },
      /DATABASE_URL/,
    ],
    [
      'DATABASE_URL has no protocol',
      { ...REQUIRED_ENV, DATABASE_URL: 'localhost:5432/taskflow' },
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
    [
      'JWT_SECRET is missing',
      { DATABASE_URL: VALID_DATABASE_URL },
      /JWT_SECRET/,
    ],
    [
      'JWT_SECRET is shorter than 32 characters',
      { ...REQUIRED_ENV, JWT_SECRET: 'a'.repeat(31) },
      /JWT_SECRET/,
    ],
    [
      'JWT_EXPIRES_IN_SECONDS is a duration string',
      { ...REQUIRED_ENV, JWT_EXPIRES_IN_SECONDS: '1h' },
      /JWT_EXPIRES_IN_SECONDS/,
    ],
    [
      'JWT_EXPIRES_IN_SECONDS is below 60',
      { ...REQUIRED_ENV, JWT_EXPIRES_IN_SECONDS: '30' },
      /JWT_EXPIRES_IN_SECONDS/,
    ],
    [
      'LOG_LEVEL is unknown',
      { ...REQUIRED_ENV, LOG_LEVEL: 'banana' },
      /LOG_LEVEL/,
    ],
    [
      'LOG_LEVEL is upper case',
      { ...REQUIRED_ENV, LOG_LEVEL: 'WARN' },
      /LOG_LEVEL/,
    ],
    [
      'RENDER_GIT_COMMIT is not a hex SHA',
      { ...REQUIRED_ENV, RENDER_GIT_COMMIT: 'main' },
      /RENDER_GIT_COMMIT/,
    ],
  ])('throws when %s', (_case, input, message) => {
    expect(() => validateEnv(input)).toThrow(message);
  });

  it('keeps RENDER_GIT_COMMIT when Render sets a full SHA', () => {
    const sha = '3f1c9a2e5b7d4c6e8f0a1b2c3d4e5f6a7b8c9d0e';
    expect(
      validateEnv({ ...REQUIRED_ENV, RENDER_GIT_COMMIT: sha })
        .RENDER_GIT_COMMIT,
    ).toBe(sha);
  });

  it.each([
    [
      'DATABASE_URL',
      { ...REQUIRED_ENV, DATABASE_URL: 'http://user:TOP_SECRET@localhost/db' },
    ],
    ['JWT_SECRET', { ...REQUIRED_ENV, JWT_SECRET: 'TOP_SECRET_too_short' }],
  ])('does not leak the %s value into the error message', (name, input) => {
    const run = () => validateEnv(input);

    // It must fail, but the message names the variable, not its value.
    expect(run).toThrow(new RegExp(name));
    expect(run).not.toThrow(/TOP_SECRET/);
  });
});
