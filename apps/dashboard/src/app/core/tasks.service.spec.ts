import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TaskDto, TaskStatus, Role } from '@turbovets/data';
import { TasksService } from './tasks.service';

const makeTask = (overrides: Partial<TaskDto> = {}): TaskDto => ({
  id: 'task-1',
  title: 'Fix login bug',
  description: 'Crash on submit',
  category: 'Engineering',
  status: TaskStatus.Todo,
  sortOrder: 0,
  organizationId: 'org-1',
  ownerId: 'user-1',
  ownerName: 'Alice Smith',
  ownerRole: Role.Admin,
  assigneeId: null,
  assigneeName: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
  ...overrides,
});

describe('TasksService', () => {
  let service: TasksService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [TasksService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(TasksService);
  });

  // ── filter ────────────────────────────────────────────────────────────────

  describe('filter', () => {
    const tasks = [
      makeTask({ id: '1', title: 'Fix login bug', description: 'Crash on submit', status: TaskStatus.Todo, sortOrder: 0 }),
      makeTask({ id: '2', title: 'Deploy to production', description: 'Push new build to production', status: TaskStatus.InProgress, sortOrder: 1 }),
      makeTask({ id: '3', title: 'Write auth tests', description: 'Add unit tests for auth module', status: TaskStatus.Done, sortOrder: 2 }),
    ];

    it('returns all tasks when filters are empty', () => {
      const result = service.filter(tasks, { status: '', search: '' });
      expect(result).toHaveLength(3);
    });

    it('filters by status', () => {
      const result = service.filter(tasks, { status: TaskStatus.Todo, search: '' });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('1');
    });

    it('filters by search term (title match)', () => {
      const result = service.filter(tasks, { status: '', search: 'auth' });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('3');
    });

    it('search is case-insensitive', () => {
      const result = service.filter(tasks, { status: '', search: 'LOGIN' });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('1');
    });

    it('returns empty array when nothing matches', () => {
      const result = service.filter(tasks, { status: '', search: 'zzz-no-match' });
      expect(result).toHaveLength(0);
    });

    it('sorts results by sortOrder ascending', () => {
      const shuffled = [tasks[2], tasks[0], tasks[1]];
      const result = service.filter(shuffled, { status: '', search: '' });
      expect(result.map((t) => t.id)).toEqual(['1', '2', '3']);
    });

    it('combines status and search filters', () => {
      const result = service.filter(tasks, { status: TaskStatus.Done, search: 'auth' });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('3');
    });

    it('returns no results when status + search combination has no match', () => {
      const result = service.filter(tasks, { status: TaskStatus.Todo, search: 'production' });
      expect(result).toHaveLength(0);
    });

    it('searches description field', () => {
      const result = service.filter(tasks, { status: '', search: 'Crash on submit' });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('1');
    });

    it('searches ownerName field', () => {
      const result = service.filter(tasks, { status: '', search: 'Alice' });
      expect(result).toHaveLength(3); // all tasks have ownerName 'Alice Smith'
    });
  });

  // ── statusBuckets ─────────────────────────────────────────────────────────

  describe('statusBuckets', () => {
    it('returns a bucket for every TaskStatus value', () => {
      const result = service.statusBuckets([]);
      const statuses = result.map((b) => b.status);
      expect(statuses).toContain(TaskStatus.Todo);
      expect(statuses).toContain(TaskStatus.InProgress);
      expect(statuses).toContain(TaskStatus.Done);
    });

    it('counts tasks correctly per status', () => {
      const tasks = [
        makeTask({ status: TaskStatus.Todo }),
        makeTask({ status: TaskStatus.Todo }),
        makeTask({ status: TaskStatus.Done }),
      ];
      const result = service.statusBuckets(tasks);
      expect(result.find((b) => b.status === TaskStatus.Todo)?.count).toBe(2);
      expect(result.find((b) => b.status === TaskStatus.Done)?.count).toBe(1);
      expect(result.find((b) => b.status === TaskStatus.InProgress)?.count).toBe(0);
    });

    it('returns zero counts when tasks list is empty', () => {
      const result = service.statusBuckets([]);
      result.forEach((b) => expect(b.count).toBe(0));
    });
  });
});
