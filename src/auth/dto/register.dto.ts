import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { NormalizeEmail } from './normalize-email.decorator';

/** Body of `POST /auth/register`. */
export class RegisterDto {
  @NormalizeEmail()
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  // Upper bound keeps huge inputs away from the (deliberately slow) hashing step.
  @MaxLength(128)
  password!: string;
}
