import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { roleInherits } from '../../../../../libs/auth/src';
import {
  AuditLogDto,
  AuditLogListResponseDto,
  AuthenticatedUser,
  Role,
  TaskStatus,
} from '../../../../../libs/data/src';
import { Repository } from 'typeorm';
import { Organization } from '../organizations/organization.entity';
import { AuditLogEntry } from './audit-log.entity';

@Injectable()
export class AuditLogService {
  constructor(
    @InjectRepository(AuditLogEntry)
    private readonly auditLogRepository: Repository<AuditLogEntry>,
    @InjectRepository(Organization)
    private readonly organizationsRepository: Repository<Organization>,
  ) {}

  async record(
    actor: AuthenticatedUser,
    action: string,
    resourceType: string,
    resourceId: string,
    organizationId: string,
    message: string,
    details?: {
      resourceSummary?: string | null;
      resourceDescription?: string | null;
      resourceCategory?: string | null;
      resourceStatus?: TaskStatus | null;
    },
  ): Promise<void> {
    const entry = this.auditLogRepository.create({
      actorId: actor.id,
      organizationId,
      action,
      resourceType,
      resourceId,
      message,
      resourceSummary: details?.resourceSummary ?? null,
      resourceDescription: details?.resourceDescription ?? null,
      resourceCategory: details?.resourceCategory ?? null,
      resourceStatus: details?.resourceStatus ?? null,
    });

    await this.auditLogRepository.save(entry);
    console.info(`[AUDIT] ${action} ${resourceType}:${resourceId} ${message}`);
  }

  async listAccessible(
    user: AuthenticatedUser,
    page = 1,
    limit = 20,
  ): Promise<AuditLogListResponseDto> {
    const organizationIds = [user.organizationId];
    if (roleInherits(user.role, Role.Admin)) {
      const childOrganizations = await this.organizationsRepository.find({
        where: { parentOrganizationId: user.organizationId },
      });
      organizationIds.push(...childOrganizations.map((organization) => organization.id));
    }

    const currentPage = Math.max(page, 1);
    const take = Math.min(Math.max(limit, 1), 50);
    const where = organizationIds.map((organizationId) => ({ organizationId }));

    const [entries, total] = await this.auditLogRepository.findAndCount({
      where,
      relations: {
        actor: true,
      },
      order: {
        createdAt: 'DESC',
      },
      skip: (currentPage - 1) * take,
      take,
    });

    const items = entries.map((entry) => ({
      id: entry.id,
      actorId: entry.actorId,
      actorName: `${entry.actor.firstName} ${entry.actor.lastName}`,
      organizationId: entry.organizationId,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      message: entry.message,
      resourceSummary: entry.resourceSummary,
      resourceDescription: entry.resourceDescription,
      resourceCategory: entry.resourceCategory,
      resourceStatus: (entry.resourceStatus as TaskStatus | null) ?? null,
      createdAt: entry.createdAt.toISOString(),
    }));

    return {
      items,
      page: currentPage,
      pageSize: take,
      total,
      totalPages: Math.max(1, Math.ceil(total / take)),
    };
  }
}
