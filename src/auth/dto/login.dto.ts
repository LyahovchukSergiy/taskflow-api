import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail } from './normalize-email.decorator';

/**
 * Body of `POST /auth/login`.
 *
 * No `@MinLength(8)`: that is a registration rule. Login only checks whether
 * the password is correct, and its error must not hint at password rules.
 */
export class LoginDto {
  /**
   * Email used at registration; letter case does not matter.
   * @example carol@example.com
   */
  @NormalizeEmail()
  @IsEmail()
  email!: string;

  /** @example carol-password-1 */
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password!: string;
}
