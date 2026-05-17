import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { roleInherits } from '../../../../../libs/auth/src';
import {
  AuthenticatedUser,
  DuplicateTaskCandidateDto,
  Role,
  TaskDto,
  TaskStatus,
} from '../../../../../libs/data/src';
import { Repository } from 'typeorm';
import { AiSearchService } from '../ai-search/ai-search.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Organization } from '../organizations/organization.entity';
import { CreateTaskDto } from './dto/create-task.dto';
import { MergeDuplicateTaskDto } from './dto/merge-duplicate-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { Task } from './task.entity';

@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(Task)
    private readonly tasksRepository: Repository<Task>,
    @InjectRepository(Organization)
    private readonly organizationsRepository: Repository<Organization>,
    private readonly aiSearchService: AiSearchService,
    private readonly auditLogService: AuditLogService,
  ) {}

  async create(
    user: AuthenticatedUser,
    dto: CreateTaskDto,
    options?: { skipDuplicateCheck?: boolean },
    openAiApiKey?: string,
  ): Promise<TaskDto> {
    const targetOrganizationId = dto.organizationId ?? user.organizationId;
    await this.assertOrganizationAccess(user, targetOrganizationId);
    if (!options?.skipDuplicateCheck) {
      const duplicates = await this.findPotentialDuplicates(user, dto, openAiApiKey);
      if (duplicates.length) {
        throw new ConflictException({
          message: 'Potential duplicate tasks detected.',
          code: 'TASK_DUPLICATES_DETECTED',
          candidates: duplicates,
        });
      }
    }

    const task = this.tasksRepository.create({
      title: dto.title,
      description: dto.description ?? null,
      category: dto.category,
      status: dto.status ?? TaskStatus.Todo,
      sortOrder: dto.sortOrder ?? 0,
      organizationId: targetOrganizationId,
      ownerId: user.id,
      assigneeId: dto.assigneeId ?? null,
    });

    const savedTask = await this.tasksRepository.save(task);
    const hydratedTask = await this.tasksRepository.findOneOrFail({
      where: { id: savedTask.id },
      relations: { owner: true, assignee: true },
    });
    const taskDto = this.toTaskDto(hydratedTask);
    await this.aiSearchService.indexTask(taskDto, openAiApiKey);

    await this.auditLogService.record(
      user,
      'task.create',
      'task',
      hydratedTask.id,
      hydratedTask.organizationId,
      `created task in organization ${hydratedTask.organizationId}`,
      {
        resourceSummary: hydratedTask.title,
        resourceDescription: hydratedTask.description,
        resourceCategory: hydratedTask.category,
        resourceStatus: hydratedTask.status,
      },
    );

    return taskDto;
  }

  async listAccessible(user: AuthenticatedUser): Promise<TaskDto[]> {
    const organizationIds = await this.getAccessibleOrganizationIds(user);
    const tasks = await this.tasksRepository.find({
      where: organizationIds.map((organizationId) => ({ organizationId })),
      relations: { owner: true, assignee: true },
      order: {
        sortOrder: 'ASC',
        updatedAt: 'DESC',
      },
    });

    return tasks.map((task) => this.toTaskDto(task));
  }

  async update(
    user: AuthenticatedUser,
    taskId: string,
    dto: UpdateTaskDto,
    openAiApiKey?: string,
  ): Promise<TaskDto> {
    const task = await this.tasksRepository.findOne({
      where: { id: taskId },
      relations: { owner: true },
    });
    if (!task) {
      throw new NotFoundException('Task not found');
    }

    const organizationIds = await this.getAccessibleOrganizationIds(user);
    if (!organizationIds.includes(task.organizationId)) {
      throw new ForbiddenException('You cannot modify this task');
    }

    const isElevated = roleInherits(user.role, Role.Admin);
    const isOwner = task.ownerId === user.id;

    if (dto.assigneeId !== undefined && !isElevated) {
      if (dto.assigneeId !== null && dto.assigneeId !== user.id) {
        throw new ForbiddenException('You can only assign tasks to yourself');
      }
    }

    const hasContentChange =
      dto.title !== undefined ||
      dto.description !== undefined ||
      dto.category !== undefined ||
      dto.organizationId !== undefined;

    if (!isElevated && !isOwner && hasContentChange) {
      throw new ForbiddenException('You cannot modify task content');
    }

    if (dto.organizationId && dto.organizationId !== task.organizationId) {
      await this.assertOrganizationAccess(user, dto.organizationId);
      task.organizationId = dto.organizationId;
    }
    if (dto.title !== undefined) task.title = dto.title;
    if (dto.description !== undefined) task.description = dto.description ?? null;
    if (dto.category !== undefined) task.category = dto.category;
    if (dto.status !== undefined) task.status = dto.status;
    if (dto.sortOrder !== undefined) task.sortOrder = dto.sortOrder;
    if (dto.assigneeId !== undefined) task.assigneeId = dto.assigneeId ?? null;

    const savedTask = await this.tasksRepository.save(task);
    const hydratedTask = await this.tasksRepository.findOneOrFail({
      where: { id: savedTask.id },
      relations: { owner: true, assignee: true },
    });
    const taskDto = this.toTaskDto(hydratedTask);
    await this.aiSearchService.indexTask(taskDto, openAiApiKey);

    await this.auditLogService.record(
      user,
      'task.update',
      'task',
      savedTask.id,
      task.organizationId,
      'updated task fields',
      {
        resourceSummary: hydratedTask.title,
        resourceDescription: hydratedTask.description,
        resourceCategory: hydratedTask.category,
        resourceStatus: hydratedTask.status,
      },
    );

    return taskDto;
  }

  async remove(user: AuthenticatedUser, taskId: string): Promise<void> {
    const task = await this.tasksRepository.findOne({
      where: { id: taskId },
      relations: { owner: true },
    });
    if (!task) {
      throw new NotFoundException('Task not found');
    }

    await this.assertTaskMutationAccess(user, task);

    const removedTaskId = task.id;
    const removedOrganizationId = task.organizationId;
    await this.tasksRepository.remove(task);
    await this.aiSearchService.removeTask(removedTaskId);
    await this.auditLogService.record(
      user,
      'task.delete',
      'task',
      removedTaskId,
      removedOrganizationId,
      'deleted task',
      {
        resourceSummary: task.title,
        resourceDescription: task.description,
        resourceCategory: task.category,
        resourceStatus: task.status,
      },
    );
  }

  async previewDuplicateCandidates(
    user: AuthenticatedUser,
    dto: CreateTaskDto,
    openAiApiKey?: string,
  ): Promise<DuplicateTaskCandidateDto[]> {
    const targetOrganizationId = dto.organizationId ?? user.organizationId;
    await this.assertOrganizationAccess(user, targetOrganizationId);
    return this.findPotentialDuplicates(user, dto, openAiApiKey);
  }

  async mergeDuplicate(
    user: AuthenticatedUser,
    dto: MergeDuplicateTaskDto,
    openAiApiKey?: string,
  ): Promise<TaskDto> {
    const task = await this.tasksRepository.findOne({
      where: { id: dto.targetTaskId },
      relations: { owner: true },
    });
    if (!task) {
      throw new NotFoundException('Task not found');
    }

    await this.assertTaskMutationAccess(user, task);

    const mergedDescription = [task.description ?? '', dto.description ?? '']
      .filter(Boolean)
      .join('\n\n')
      .trim();
    const mergedTitle =
      task.title.length >= dto.title.length ? task.title : dto.title;

    task.title = mergedTitle;
    task.description = mergedDescription || task.description;
    task.category = task.category || dto.category;

    const savedTask = await this.tasksRepository.save(task);
    const hydratedTask = await this.tasksRepository.findOneOrFail({
      where: { id: savedTask.id },
      relations: { owner: true },
    });
    const taskDto = this.toTaskDto(hydratedTask);
    await this.aiSearchService.indexTask(taskDto, openAiApiKey);

    await this.auditLogService.record(
      user,
      'task.merge_duplicate',
      'task',
      hydratedTask.id,
      hydratedTask.organizationId,
      `merged duplicate draft into task ${hydratedTask.id}`,
      {
        resourceSummary: hydratedTask.title,
        resourceDescription: hydratedTask.description,
        resourceCategory: hydratedTask.category,
        resourceStatus: hydratedTask.status,
      },
    );

    return taskDto;
  }

  async findTaskForChat(
    user: AuthenticatedUser,
    query: string,
    openAiApiKey?: string,
  ): Promise<TaskDto | null> {
    const tasks = await this.listAccessible(user);
    const normalizedQuery = query.trim().toLowerCase();
    const directKey = normalizedQuery.match(/task[-\s]?([a-z0-9]{4})/i)?.[1];
    if (directKey) {
      const byKey = tasks.find((task) => task.id.slice(0, 4).toLowerCase() === directKey.toLowerCase());
      if (byKey) {
        return byKey;
      }
    }

    const exact = tasks.find((task) => task.title.toLowerCase() === normalizedQuery);
    if (exact) {
      return exact;
    }

    const results = await this.aiSearchService.searchTasks(tasks, query, 1, openAiApiKey);
    return results[0]?.similarity && results[0].similarity >= 0.25 ? results[0].task : null;
  }

  async getAccessibleTaskDtos(user: AuthenticatedUser): Promise<TaskDto[]> {
    return this.listAccessible(user);
  }

  private async assertTaskMutationAccess(
    user: AuthenticatedUser,
    task: Task,
  ): Promise<void> {
    const organizationIds = await this.getAccessibleOrganizationIds(user);
    const sameScope = organizationIds.includes(task.organizationId);
    const isElevated = roleInherits(user.role, Role.Admin);
    const isOwner = task.ownerId === user.id;

    if (!(sameScope && (isElevated || isOwner))) {
      throw new ForbiddenException('You cannot modify this task');
    }
  }

  private async assertOrganizationAccess(
    user: AuthenticatedUser,
    targetOrganizationId: string,
  ): Promise<void> {
    const organizationIds = await this.getAccessibleOrganizationIds(user);
    if (!organizationIds.includes(targetOrganizationId)) {
      throw new ForbiddenException('Organization is outside your access scope');
    }
  }

  private async getAccessibleOrganizationIds(
    user: AuthenticatedUser,
  ): Promise<string[]> {
    const organizationIds = [user.organizationId];
    if (roleInherits(user.role, Role.Admin)) {
      const children = await this.organizationsRepository.find({
        where: { parentOrganizationId: user.organizationId },
      });
      organizationIds.push(...children.map((organization) => organization.id));
    } else {
      const ownOrg = await this.organizationsRepository.findOne({
        where: { id: user.organizationId },
      });
      if (ownOrg?.parentOrganizationId) {
        organizationIds.push(ownOrg.parentOrganizationId);
      }
    }

    return organizationIds;
  }

  private toTaskDto(task: Task): TaskDto {
    return {
      id: task.id,
      title: task.title,
      description: task.description,
      category: task.category,
      status: task.status,
      sortOrder: task.sortOrder,
      organizationId: task.organizationId,
      ownerId: task.ownerId,
      ownerName: `${task.owner.firstName} ${task.owner.lastName}`,
      ownerRole: task.owner.role,
      assigneeId: task.assigneeId,
      assigneeName: task.assignee
        ? `${task.assignee.firstName} ${task.assignee.lastName}`
        : null,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  }

  private async findPotentialDuplicates(
    user: AuthenticatedUser,
    dto: Pick<CreateTaskDto, 'title' | 'description' | 'category' | 'status'>,
    openAiApiKey?: string,
  ): Promise<DuplicateTaskCandidateDto[]> {
    const tasks = await this.listAccessible(user);
    return this.aiSearchService.findPotentialDuplicates(tasks, dto, 0.52, undefined, openAiApiKey);
  }
}
