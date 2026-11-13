import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Not @Global(): every module that needs the database imports PrismaModule
 * explicitly, so its dependencies stay visible.
 */
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
