import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { NormalizeEmail } from './normalize-email.decorator';

/** Body of `POST /auth/register`. */
// Swagger examples use a made-up user "carol", not the seed users: the seed
// password lives in .env, never in code. Register then login with the examples.
export class RegisterDto {
  /**
   * Login email. Stored lowercased, surrounding spaces are trimmed.
   * @example carol@example.com
   */
  @NormalizeEmail()
  @IsEmail()
  email!: string;

  /**
   * 8 to 128 characters.
   * @example carol-password-1
   */
  @IsString()
  @MinLength(8)
  // Upper bound keeps huge inputs away from the (deliberately slow) hashing step.
  @MaxLength(128)
  password!: string;
}
