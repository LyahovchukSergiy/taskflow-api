import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import type { EnvironmentVariables } from '../config/env.validation';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';

@Module({
  imports: [
    UsersModule,
    // registerAsync: the secret comes from ConfigService, which holds the
    // validated config. A sync register({ secret: process.env... }) would read
    // the raw, unchecked string.
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => ({
        secret: config.get('JWT_SECRET', { infer: true }),
        // Seconds as a number: matches jsonwebtoken's `StringValue | number`.
        signOptions: {
          expiresIn: config.get('JWT_EXPIRES_IN_SECONDS', { infer: true }),
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    // APP_GUARD applies to every route in the app, not only to this module.
    // Registered here because this module has JwtService for the guard.
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AuthModule {}
