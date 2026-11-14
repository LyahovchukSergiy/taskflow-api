import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { UsersService } from './users.service';

/**
 * Exports `UsersService` so `AuthModule` can inject it. Without `exports`
 * the provider stays private to this module.
 */
@Module({
  imports: [PrismaModule],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
