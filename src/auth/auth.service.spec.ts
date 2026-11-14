import { ConflictException, UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import { hash, verify } from 'argon2';
import { Prisma } from '../generated/prisma/client';
import type { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  // Plain objects instead of Nest DI: the service needs only these methods.
  const usersService = { findByEmail: jest.fn(), create: jest.fn() };
  const jwtService = { signAsync: jest.fn() };
  let service: AuthService;

  beforeEach(() => {
    jest.resetAllMocks();
    jwtService.signAsync.mockResolvedValue('signed-token');
    service = new AuthService(
      usersService as unknown as UsersService,
      jwtService as unknown as JwtService,
    );
  });

  describe('register', () => {
    it('stores an argon2 hash of the password and hides it in the response', async () => {
      usersService.create.mockImplementation(
        (data: { email: string; passwordHash: string }) =>
          Promise.resolve({
            id: 1,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
      );

      const result = await service.register({
        email: 'carol@example.com',
        password: 'carol-password',
      });

      const [saved] = usersService.create.mock.calls[0] as [
        { passwordHash: string },
      ];
      // Real argon2, not a mock: checks the actual stored format.
      expect(saved.passwordHash).toMatch(/^\$argon2id\$/);
      expect(saved.passwordHash).not.toContain('carol-password');
      await expect(verify(saved.passwordHash, 'carol-password')).resolves.toBe(
        true,
      );
      expect(result).not.toHaveProperty('passwordHash');
      expect(Object.keys(result).sort()).toEqual(['createdAt', 'email', 'id']);
    });

    it('maps a duplicate email (Prisma P2002) to 409', async () => {
      usersService.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: '7.10.1',
        }),
      );

      await expect(
        service.register({
          email: 'alice@example.com',
          password: 'whatever-123',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('rethrows any other database error unchanged', async () => {
      const dbDown = new Error('Connection terminated');
      usersService.create.mockRejectedValue(dbDown);

      await expect(
        service.register({
          email: 'dave@example.com',
          password: 'whatever-123',
        }),
      ).rejects.toBe(dbDown);
    });
  });

  describe('login', () => {
    let storedHash: string;

    beforeAll(async () => {
      // Hash once: argon2 is slow on purpose.
      storedHash = await hash('right-password');
    });

    const alice = () => ({
      id: 1,
      email: 'alice@example.com',
      passwordHash: storedHash,
    });

    it('returns a signed token with sub and email for the right password', async () => {
      usersService.findByEmail.mockResolvedValue(alice());

      await expect(
        service.login({
          email: 'alice@example.com',
          password: 'right-password',
        }),
      ).resolves.toEqual({ accessToken: 'signed-token' });
      expect(jwtService.signAsync).toHaveBeenCalledWith({
        sub: 1,
        email: 'alice@example.com',
      });
    });

    it('rejects a wrong password and an unknown email with the same 401', async () => {
      // Both cases must be indistinguishable for the client (user enumeration).
      const expected = new UnauthorizedException('Invalid email or password');

      // Sequential on purpose: each promise gets its handler right away. Started
      // together, the unknown-email one rejects instantly (no argon2 call) while
      // the first await is still hashing, and Jest reports an unhandled rejection.
      usersService.findByEmail.mockResolvedValueOnce(alice());
      await expect(
        service.login({
          email: 'alice@example.com',
          password: 'wrong-password',
        }),
      ).rejects.toThrow(expected);

      usersService.findByEmail.mockResolvedValueOnce(null);
      await expect(
        service.login({
          email: 'nobody@example.com',
          password: 'right-password',
        }),
      ).rejects.toThrow(expected);

      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });
  });
});
