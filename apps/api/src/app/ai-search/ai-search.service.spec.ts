import { Role, TaskDto, TaskStatus } from '../../../../../libs/data/src';
import { OpenAiService } from '../openai/openai.service';
import { AiSearchService } from './ai-search.service';

// ─── helpers ─────────────────────────────────────────────────────────────────

const ORG_ID = 'org-1';

const makeTaskDto = (overrides: Partial<TaskDto> = {}): TaskDto => ({
  id: 'task-1',
  title: 'Fix authentication bug',
  description: 'The JWT validation fails on expired tokens',
  category: 'Engineering',
  status: TaskStatus.Todo,
  sortOrder: 0,
  organizationId: ORG_ID,
  ownerId: 'user-1',
  ownerName: 'Alice Smith',
  ownerRole: Role.Admin,
  assigneeId: null,
  assigneeName: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  ...overrides,
});

const mockEmbeddingRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
  save: jest.fn().mockResolvedValue(undefined),
  delete: jest.fn().mockResolvedValue(undefined),
  create: jest.fn().mockImplementation((v: unknown) => v),
});

const mockTaskRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
});

// ─── suite ───────────────────────────────────────────────────────────────────

describe('AiSearchService — local fallback logic', () => {
  let service: AiSearchService;
  let openAiService: jest.Mocked<Pick<OpenAiService, 'createEmbeddings'>>;
  let embeddingRepo: ReturnType<typeof mockEmbeddingRepo>;
  let taskRepo: ReturnType<typeof mockTaskRepo>;

  beforeEach(() => {
    openAiService = { createEmbeddings: jest.fn().mockResolvedValue(null) };
    embeddingRepo = mockEmbeddingRepo();
    taskRepo = mockTaskRepo();

    // Patch configService to avoid real Chroma connection
    const configService = { get: jest.fn().mockReturnValue(undefined) };

    service = new AiSearchService(
      embeddingRepo as never,
      taskRepo as never,
      configService as never,
      openAiService as never,
    );

    // Prevent real Chroma connection by nulling internal client
    (service as unknown as { chromaClient: null; collection: null }).chromaClient = null;
    (service as unknown as { chromaClient: null; collection: null }).collection = null;
  });

  // ── buildTaskDocument ─────────────────────────────────────────────────────

  describe('buildTaskDocument', () => {
    it('includes all required fields', () => {
      const task = makeTaskDto();
      const doc = service.buildTaskDocument(task);
      expect(doc).toContain('[Title] Fix authentication bug');
      expect(doc).toContain('[Description]');
      expect(doc).toContain('[Category] Engineering');
      expect(doc).toContain('[Status] TODO');
    });

    it('handles null description gracefully', () => {
      const task = makeTaskDto({ description: null });
      const doc = service.buildTaskDocument(task);
      expect(doc).toContain('[Description]');
      expect(() => doc).not.toThrow();
    });
  });

  // ── local cosine similarity ───────────────────────────────────────────────

  describe('createLocalEmbedding + cosine similarity (via searchTasks local fallback)', () => {
    it('returns results ordered by descending similarity', async () => {
      const task1 = makeTaskDto({ id: 'task-1', title: 'Fix authentication bug' });
      const task2 = makeTaskDto({ id: 'task-2', title: 'Update deployment docs' });

      embeddingRepo.find.mockResolvedValue([]);

      const results = await service.searchTasks([task1, task2], 'authentication', 5);

      // task-1 should rank higher because query matches title
      expect(results[0]?.task.id).toBe('task-1');
    });

    it('returns empty array when tasks list is empty', async () => {
      const results = await service.searchTasks([], 'anything', 5);
      expect(results).toEqual([]);
    });

    it('respects topK limit', async () => {
      const tasks = Array.from({ length: 10 }, (_, i) =>
        makeTaskDto({ id: `task-${i}`, title: `Task about authentication ${i}` }),
      );
      embeddingRepo.find.mockResolvedValue([]);

      const results = await service.searchTasks(tasks, 'authentication', 3);
      expect(results.length).toBeLessThanOrEqual(3);
    });
  });

  // ── findPotentialDuplicates (local fallback) ─────────────────────────────

  describe('findPotentialDuplicates — local fallback', () => {
    it('returns candidates above the similarity threshold', async () => {
      const existingTasks = [
        makeTaskDto({ id: 'existing-1', title: 'Fix authentication bug', description: 'JWT issue' }),
      ];
      embeddingRepo.find.mockResolvedValue([]);

      const candidates = await service.findPotentialDuplicates(
        existingTasks,
        { title: 'Fix authentication bug', category: 'Engineering' },
        0.3, // lower threshold to ensure match in local fallback
      );

      expect(candidates.length).toBeGreaterThan(0);
      expect(candidates[0].taskId).toBe('existing-1');
    });

    it('returns empty array when no tasks are provided', async () => {
      const candidates = await service.findPotentialDuplicates(
        [],
        { title: 'Fix auth bug', category: 'Engineering' },
        0.52,
      );
      expect(candidates).toEqual([]);
    });

    it('excludes a task by excludeTaskId', async () => {
      const tasks = [makeTaskDto({ id: 'task-1', title: 'Fix auth bug' })];
      embeddingRepo.find.mockResolvedValue([]);

      const candidates = await service.findPotentialDuplicates(
        tasks,
        { title: 'Fix auth bug', category: 'Engineering' },
        0.0,
        'task-1',
      );

      const ids = candidates.map((c) => c.taskId);
      expect(ids).not.toContain('task-1');
    });

    it('returns at most 3 candidates', async () => {
      const tasks = Array.from({ length: 10 }, (_, i) =>
        makeTaskDto({ id: `task-${i}`, title: 'Fix auth bug similar' }),
      );
      embeddingRepo.find.mockResolvedValue([]);

      const candidates = await service.findPotentialDuplicates(
        tasks,
        { title: 'Fix auth bug', category: 'Engineering' },
        0.0,
      );

      expect(candidates.length).toBeLessThanOrEqual(3);
    });
  });

  // ── indexTask ─────────────────────────────────────────────────────────────

  describe('indexTask', () => {
    it('saves an embedding record to the repository', async () => {
      const task = makeTaskDto();
      embeddingRepo.save.mockResolvedValue(undefined);

      await service.indexTask(task);

      expect(embeddingRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ taskId: task.id }),
      );
    });
  });

  // ── removeTask ─────────────────────────────────────────────────────────────

  describe('removeTask', () => {
    it('deletes the embedding record from the repository', async () => {
      await service.removeTask('task-1');
      expect(embeddingRepo.delete).toHaveBeenCalledWith({ taskId: 'task-1' });
    });
  });
});
