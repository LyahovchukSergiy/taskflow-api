import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail } from './normalize-email.decorator';

/**
 * Body of `POST /auth/login`.
 *
 * No `@MinLength(8)`: that is a registration rule. Login only checks whether
 * the password is correct, and its error must not hint at password rules.
 */
export class LoginDto {
  @NormalizeEmail()
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;
}
