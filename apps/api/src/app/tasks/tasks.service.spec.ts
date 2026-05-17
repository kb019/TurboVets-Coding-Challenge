import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AuthenticatedUser, Role, TaskDto, TaskStatus } from '../../../../../libs/data/src';
import { AiSearchService } from '../ai-search/ai-search.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Organization } from '../organizations/organization.entity';
import { Task } from './task.entity';
import { TasksService } from './tasks.service';

// ─── helpers ────────────────────────────────────────────────────────────────

const ORG_ID = 'org-1';
const CHILD_ORG_ID = 'org-child';
const USER_ID = 'user-1';

const makeUser = (role: Role = Role.Admin, orgId = ORG_ID): AuthenticatedUser => ({
  id: USER_ID,
  email: 'test@example.com',
  firstName: 'Test',
  lastName: 'User',
  role,
  organizationId: orgId,
});

const makeOwner = () => ({
  id: USER_ID,
  firstName: 'Test',
  lastName: 'User',
  role: Role.Admin,
});

const makeTask = (overrides: Partial<Task> = {}): Task =>
  ({
    id: 'task-uuid-1234',
    title: 'Fix login bug',
    description: 'The login page crashes on submit',
    category: 'Engineering',
    status: TaskStatus.Todo,
    sortOrder: 0,
    organizationId: ORG_ID,
    ownerId: USER_ID,
    owner: makeOwner() as never,
    assignee: null,
    assigneeId: null,
    createdAt: new Date('2025-01-01'),
    updatedAt: new Date('2025-01-01'),
    ...overrides,
  }) as Task;

const makeTaskDto = (overrides: Partial<TaskDto> = {}): TaskDto => ({
  id: 'task-uuid-1234',
  title: 'Fix login bug',
  description: 'The login page crashes on submit',
  category: 'Engineering',
  status: TaskStatus.Todo,
  sortOrder: 0,
  organizationId: ORG_ID,
  ownerId: USER_ID,
  ownerName: 'Test User',
  ownerRole: Role.Admin,
  assigneeId: null,
  assigneeName: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  ...overrides,
});

const mockRepo = <T>() => ({
  find: jest.fn<Promise<T[]>, [unknown?]>(),
  findOne: jest.fn<Promise<T | null>, [unknown?]>(),
  findOneOrFail: jest.fn<Promise<T>, [unknown?]>(),
  save: jest.fn<Promise<T>, [unknown?]>(),
  create: jest.fn<T, [unknown?]>(),
  remove: jest.fn<Promise<T>, [unknown?]>(),
  delete: jest.fn(),
});

// ─── suite ──────────────────────────────────────────────────────────────────

describe('TasksService', () => {
  let service: TasksService;
  let tasksRepo: ReturnType<typeof mockRepo<Task>>;
  let orgsRepo: ReturnType<typeof mockRepo<Organization>>;
  let aiSearch: jest.Mocked<Pick<AiSearchService, 'indexTask' | 'removeTask' | 'findPotentialDuplicates' | 'searchTasks'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;

  beforeEach(() => {
    tasksRepo = mockRepo<Task>();
    orgsRepo = mockRepo<Organization>();
    aiSearch = {
      indexTask: jest.fn().mockResolvedValue(undefined),
      removeTask: jest.fn().mockResolvedValue(undefined),
      findPotentialDuplicates: jest.fn().mockResolvedValue([]),
      searchTasks: jest.fn().mockResolvedValue([]),
    };
    auditLog = { record: jest.fn().mockResolvedValue(undefined) };

    service = new TasksService(
      tasksRepo as never,
      orgsRepo as never,
      aiSearch as never,
      auditLog as never,
    );
  });

  // ── listAccessible ────────────────────────────────────────────────────────

  describe('listAccessible', () => {
    it('Admin sees own org + child orgs', async () => {
      const user = makeUser(Role.Admin);
      const childOrg = { id: CHILD_ORG_ID, parentOrganizationId: ORG_ID } as Organization;
      orgsRepo.find.mockResolvedValue([childOrg]);

      const task = makeTask();
      tasksRepo.find.mockResolvedValue([task]);

      const result = await service.listAccessible(user);

      expect(orgsRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { parentOrganizationId: ORG_ID } }),
      );
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe(task.id);
    });

    it('Viewer sees own org + parent org only', async () => {
      const user = makeUser(Role.Viewer, CHILD_ORG_ID);
      const ownOrg = { id: CHILD_ORG_ID, parentOrganizationId: ORG_ID } as Organization;
      orgsRepo.findOne.mockResolvedValue(ownOrg);
      tasksRepo.find.mockResolvedValue([]);

      await service.listAccessible(user);

      // Should query tasks across both child org and parent org
      const findCall = tasksRepo.find.mock.calls[0][0] as { where: { organizationId: string }[] };
      const queried = findCall.where.map((w) => w.organizationId);
      expect(queried).toContain(CHILD_ORG_ID);
      expect(queried).toContain(ORG_ID);
    });
  });

  // ── create ────────────────────────────────────────────────────────────────

  describe('create', () => {
    beforeEach(() => {
      orgsRepo.find.mockResolvedValue([]); // no child orgs for admin scope
      const savedTask = makeTask();
      tasksRepo.find.mockResolvedValue([savedTask]); // listAccessible inside findPotentialDuplicates
      tasksRepo.create.mockReturnValue(savedTask);
      tasksRepo.save.mockResolvedValue(savedTask);
      tasksRepo.findOneOrFail.mockResolvedValue(savedTask);
    });

    it('creates a task and indexes it when no duplicates found', async () => {
      const user = makeUser(Role.Admin);
      const result = await service.create(user, {
        title: 'Fix login bug',
        category: 'Engineering',
        status: TaskStatus.Todo,
      });

      expect(aiSearch.findPotentialDuplicates).toHaveBeenCalled();
      expect(aiSearch.indexTask).toHaveBeenCalled();
      expect(auditLog.record).toHaveBeenCalledWith(
        expect.anything(),
        'task.create',
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.any(String),
        expect.anything(),
      );
      expect(result.title).toBe('Fix login bug');
    });

    it('throws ConflictException when duplicates are detected', async () => {
      const user = makeUser(Role.Admin);
      const candidate = { taskId: 'dup-1', title: 'Fix login', similarity: 0.95 };
      aiSearch.findPotentialDuplicates.mockResolvedValue([candidate as never]);

      await expect(
        service.create(user, { title: 'Fix login bug', category: 'Engineering' }),
      ).rejects.toThrow(ConflictException);
    });

    it('skips duplicate check when skipDuplicateCheck is true', async () => {
      const user = makeUser(Role.Admin);
      await service.create(
        user,
        { title: 'Fix login bug', category: 'Engineering' },
        { skipDuplicateCheck: true },
      );

      expect(aiSearch.findPotentialDuplicates).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when org is out of scope', async () => {
      const user = makeUser(Role.Admin, 'other-org');
      orgsRepo.find.mockResolvedValue([]); // no children

      await expect(
        service.create(user, { title: 'Task', category: 'General', organizationId: ORG_ID }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  // ── update ────────────────────────────────────────────────────────────────

  describe('update', () => {
    it('throws NotFoundException when task does not exist', async () => {
      tasksRepo.findOne.mockResolvedValue(null);

      await expect(service.update(makeUser(), 'bad-id', { title: 'X' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('allows Admin to update any task in scope', async () => {
      const user = makeUser(Role.Admin);
      const task = makeTask({ ownerId: 'someone-else' });
      tasksRepo.findOne.mockResolvedValue(task);
      orgsRepo.find.mockResolvedValue([]);
      tasksRepo.save.mockResolvedValue({ ...task, title: 'Updated' });
      tasksRepo.findOneOrFail.mockResolvedValue({ ...task, title: 'Updated' } as Task);

      const result = await service.update(user, task.id, { title: 'Updated' });
      expect(result.title).toBe('Updated');
    });

    it('throws ForbiddenException when Viewer tries to edit another user task', async () => {
      const user = makeUser(Role.Viewer);
      const task = makeTask({ ownerId: 'another-user' });
      tasksRepo.findOne.mockResolvedValue(task);
      orgsRepo.findOne.mockResolvedValue({ id: ORG_ID, parentOrganizationId: null } as Organization);

      await expect(service.update(user, task.id, { title: 'Hacked' })).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('allows task owner (Viewer) to update status', async () => {
      const user = makeUser(Role.Viewer);
      const task = makeTask({ ownerId: USER_ID });
      tasksRepo.findOne.mockResolvedValue(task);
      orgsRepo.findOne.mockResolvedValue({ id: ORG_ID, parentOrganizationId: null } as Organization);
      tasksRepo.save.mockResolvedValue({ ...task, status: TaskStatus.Done });
      tasksRepo.findOneOrFail.mockResolvedValue({ ...task, status: TaskStatus.Done } as Task);

      const result = await service.update(user, task.id, { status: TaskStatus.Done });
      expect(result.status).toBe(TaskStatus.Done);
    });
  });

  // ── remove ────────────────────────────────────────────────────────────────

  describe('remove', () => {
    it('throws NotFoundException when task does not exist', async () => {
      tasksRepo.findOne.mockResolvedValue(null);
      await expect(service.remove(makeUser(), 'bad-id')).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when user is Viewer and not owner', async () => {
      const user = makeUser(Role.Viewer);
      const task = makeTask({ ownerId: 'someone-else' });
      tasksRepo.findOne.mockResolvedValue(task);
      orgsRepo.findOne.mockResolvedValue({ id: ORG_ID, parentOrganizationId: null } as Organization);

      await expect(service.remove(user, task.id)).rejects.toThrow(ForbiddenException);
    });

    it('removes task and de-indexes it when Admin', async () => {
      const user = makeUser(Role.Admin);
      const task = makeTask();
      tasksRepo.findOne.mockResolvedValue(task);
      orgsRepo.find.mockResolvedValue([]); // no child orgs
      tasksRepo.remove.mockResolvedValue(task);

      await service.remove(user, task.id);

      expect(tasksRepo.remove).toHaveBeenCalledWith(task);
      expect(aiSearch.removeTask).toHaveBeenCalledWith(task.id);
      expect(auditLog.record).toHaveBeenCalledWith(
        expect.anything(),
        'task.delete',
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.any(String),
        expect.anything(),
      );
    });
  });

  // ── findTaskForChat ────────────────────────────────────────────────────────

  describe('findTaskForChat', () => {
    it('returns task when exact title matches', async () => {
      const user = makeUser();
      orgsRepo.find.mockResolvedValue([]);
      tasksRepo.find.mockResolvedValue([makeTask()]);

      const result = await service.findTaskForChat(user, 'fix login bug');
      expect(result?.title).toBe('Fix login bug');
    });

    it('returns null when no task matches and search score is low', async () => {
      const user = makeUser();
      orgsRepo.find.mockResolvedValue([]);
      tasksRepo.find.mockResolvedValue([makeTask()]);
      aiSearch.searchTasks.mockResolvedValue([{ task: makeTaskDto(), similarity: 0.1 }]);

      const result = await service.findTaskForChat(user, 'completely unrelated query xyz');
      expect(result).toBeNull();
    });
  });
});
