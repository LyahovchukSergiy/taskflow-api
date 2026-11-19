import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import type { AuthUser, PublicUser } from './auth.types';
import { CurrentUser } from './current-user.decorator';
// Regular (not type-only) imports: ValidationPipe reads the DTO classes from
// `design:paramtypes` metadata at runtime. With `import type` the metadata
// becomes `Object` and validation is silently skipped.
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { Public } from './public.decorator';

/** HTTP layer for auth: path, method, status code. Rules live in AuthService. */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /** 201 with the new user, without the password hash. */
  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto): Promise<PublicUser> {
    return this.authService.register(dto);
  }

  /** Login creates nothing, so 200 instead of the POST default 201. */
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto): Promise<{ accessToken: string }> {
    return this.authService.login(dto);
  }

  /** Protected: shows whom the token belongs to. No database query. */
  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }
}
