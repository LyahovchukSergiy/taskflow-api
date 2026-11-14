import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from 'argon2';
import { Prisma } from '../generated/prisma/client';
import { UsersService } from '../users/users.service';
import type { JwtPayload, PublicUser } from './auth.types';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';

// One message for "unknown email" and "wrong password": the response must not
// reveal which emails are registered (user enumeration).
const INVALID_CREDENTIALS = 'Invalid email or password';

/**
 * Registration and login rules. The only place that sees plain passwords and
 * password hashes; neither of them leaves this class.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  /** @throws ConflictException (409) if the email is already registered. */
  async register(dto: RegisterDto): Promise<PublicUser> {
    // argon2id with a fresh random salt; salt and parameters live inside the hash string.
    const passwordHash = await hash(dto.password);

    try {
      const user = await this.usersService.create({
        email: dto.email,
        passwordHash,
      });
      // Explicit pick: passwordHash (and any future column) never leaves this service.
      return { id: user.id, email: user.email, createdAt: user.createdAt };
    } catch (error) {
      // P2002 = unique constraint violation on users.email. The unique index is
      // the only race-free check: a findByEmail before create could be outrun
      // by a parallel request with the same email.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }
  }

  /** @throws UnauthorizedException (401) for an unknown email or a wrong password alike. */
  async login(dto: LoginDto): Promise<{ accessToken: string }> {
    const user = await this.usersService.findByEmail(dto.email);

    if (!user || !(await verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const payload: JwtPayload = { sub: user.id, email: user.email };
    return { accessToken: await this.jwtService.signAsync(payload) };
  }
}
