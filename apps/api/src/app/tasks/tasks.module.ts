import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiSearchModule } from '../ai-search/ai-search.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { Organization } from '../organizations/organization.entity';
import { RbacGuard } from '../rbac/rbac.guard';
import { Task } from './task.entity';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';

@Module({
  imports: [TypeOrmModule.forFeature([Task, Organization]), AuditLogModule, AiSearchModule],
  controllers: [TasksController],
  providers: [TasksService, RbacGuard],
  exports: [TasksService],
})
export class TasksModule {}
