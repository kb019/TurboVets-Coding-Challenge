import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Organization } from '../organizations/organization.entity';
import { RbacGuard } from '../rbac/rbac.guard';
import { AuditLogController } from './audit-log.controller';
import { AuditLogEntry } from './audit-log.entity';
import { AuditLogService } from './audit-log.service';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLogEntry, Organization])],
  controllers: [AuditLogController],
  providers: [AuditLogService, RbacGuard],
  exports: [AuditLogService],
})
export class AuditLogModule {}
