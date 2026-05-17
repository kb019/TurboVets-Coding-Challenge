import { AuthenticatedUser, ChatIntent, Role, TaskStatus } from '../../../../../libs/data/src';
import { AiSearchService } from '../ai-search/ai-search.service';
import { OpenAiService } from '../openai/openai.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { ChatMessage } from './chat-message.entity';
import { ChatService } from './chat.service';

// ─── helpers ─────────────────────────────────────────────────────────────────

const USER: AuthenticatedUser = {
  id: 'u1',
  email: 'test@example.com',
  firstName: 'Alice',
  lastName: 'Smith',
  role: Role.Admin,
  organizationId: 'org-1',
};

const mockRepo = () => ({
  find: jest.fn().mockResolvedValue([]),
  findOne: jest.fn().mockResolvedValue(null),
  save: jest.fn().mockImplementation((v: unknown) => Promise.resolve(v)),
  create: jest.fn().mockImplementation((v: unknown) => v),
  delete: jest.fn().mockResolvedValue(undefined),
});

const makeSavedMessage = (overrides: Partial<ChatMessage> = {}): ChatMessage =>
  ({
    id: 'msg-1',
    userId: USER.id,
    user: {} as never,
    role: 'assistant',
    content: 'Hello',
    intent: null,
    sources: [],
    duplicateCandidates: [],
    draftTask: null,
    pendingAction: null,
    refreshedTasks: false,
    createdAt: new Date('2025-01-01'),
    ...overrides,
  }) as unknown as ChatMessage;

// ─── suite ───────────────────────────────────────────────────────────────────

describe('ChatService — private helpers', () => {
  let service: ChatService;
  let chatRepo: ReturnType<typeof mockRepo>;
  let pendingRepo: ReturnType<typeof mockRepo>;
  let tasksService: jest.Mocked<Pick<TasksService, 'getAccessibleTaskDtos' | 'findTaskForChat' | 'create' | 'update' | 'remove'>>;
  let usersService: jest.Mocked<Pick<UsersService, 'listInScope'>>;
  let aiSearch: jest.Mocked<Pick<AiSearchService, 'searchTasks' | 'findPotentialDuplicates'>>;
  let openAi: jest.Mocked<Pick<OpenAiService, 'isConfigured' | 'createResponse' | 'streamResponseText' | 'createEmbeddings'>>;

  beforeEach(() => {
    chatRepo = mockRepo();
    pendingRepo = mockRepo();
    tasksService = {
      getAccessibleTaskDtos: jest.fn().mockResolvedValue([]),
      findTaskForChat: jest.fn().mockResolvedValue(null),
      create: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };
    usersService = { listInScope: jest.fn().mockResolvedValue([]) };
    aiSearch = {
      searchTasks: jest.fn().mockResolvedValue([]),
      findPotentialDuplicates: jest.fn().mockResolvedValue([]),
    };
    openAi = {
      isConfigured: jest.fn().mockReturnValue(false),
      createResponse: jest.fn().mockResolvedValue(null),
      streamResponseText: jest.fn().mockImplementation(async function* () {}),
      createEmbeddings: jest.fn().mockResolvedValue(null),
    };

    service = new ChatService(
      chatRepo as never,
      pendingRepo as never,
      tasksService as never,
      usersService as never,
      aiSearch as never,
      openAi as never,
    );
  });

  // ── detectIntent (via any cast) ───────────────────────────────────────────

  describe('detectIntent', () => {
    const detect = (msg: string): ChatIntent =>
      (service as unknown as { detectIntent(m: string): ChatIntent }).detectIntent(msg);

    it('returns create_task for "create a task"', () =>
      expect(detect('create a task to fix the bug')).toBe('create_task'));

    it('returns create_task for "remind me to …"', () =>
      expect(detect('remind me to deploy the app')).toBe('create_task'));

    it('returns create_task for "add new task"', () =>
      expect(detect('add new task for testing')).toBe('create_task'));

    it('returns delete_task for "delete that task"', () =>
      expect(detect('delete that task please')).toBe('delete_task'));

    it('returns delete_task for "remove the auth task"', () =>
      expect(detect('remove the auth task')).toBe('delete_task'));

    it('returns update_task for "mark as done"', () =>
      expect(detect('mark the login task as done')).toBe('update_task'));

    it('returns update_task for "move to in progress"', () =>
      expect(detect('move it to in progress')).toBe('update_task'));

    it('returns status_report for "summarize progress"', () =>
      expect(detect('summarize team progress this week')).toBe('status_report'));

    it('returns query for questions ending with ?', () =>
      expect(detect('What tasks are assigned to me?')).toBe('query'));

    it('returns query for "show all tasks"', () =>
      expect(detect('show all tasks')).toBe('query'));

    it('returns unknown for unrecognized input', () =>
      expect(detect('hello there')).toBe('unknown'));
  });

  // ── stripToolCallXml (via any cast) ──────────────────────────────────────

  describe('stripToolCallXml', () => {
    const strip = (s: string): string =>
      (service as unknown as { stripToolCallXml(s: string): string }).stripToolCallXml(s);

    it('removes a single tool_call block', () =>
      expect(strip('<tool_call name="search_tasks">{"query":"test"}</tool_call>I found 3 tasks.')).toBe(
        'I found 3 tasks.',
      ));

    it('removes multiple tool_call blocks', () =>
      expect(
        strip('<tool_call name="a">1</tool_call> Hello <tool_call name="b">2</tool_call> World'),
      ).toBe('Hello World'));

    it('leaves text without tool calls unchanged', () =>
      expect(strip('No tool calls here.')).toBe('No tool calls here.'));

    it('handles multiline tool_call blocks', () =>
      expect(strip('<tool_call name="x">\n{"q":"test"}\n</tool_call>Done.')).toBe('Done.'));
  });

  // ── buildOpenAiTools ─────────────────────────────────────────────────────

  describe('buildOpenAiTools', () => {
    const tools = () =>
      (service as unknown as { buildOpenAiTools(): unknown[] }).buildOpenAiTools();

    it('returns 4 tools', () => expect(tools()).toHaveLength(4));

    it('includes search_tasks tool', () =>
      expect(tools().map((t: unknown) => (t as { name: string }).name)).toContain('search_tasks'));

    it('includes create_task tool', () =>
      expect(tools().map((t: unknown) => (t as { name: string }).name)).toContain('create_task'));

    it('includes update_task tool', () =>
      expect(tools().map((t: unknown) => (t as { name: string }).name)).toContain('update_task'));

    it('includes prepare_delete_task tool', () =>
      expect(tools().map((t: unknown) => (t as { name: string }).name)).toContain(
        'prepare_delete_task',
      ));

    it('all tools have strict: true', () =>
      expect(
        (tools() as { strict?: boolean }[]).every((t) => t.strict === true),
      ).toBe(true));

    it('search_tasks has all properties in required', () => {
      const tool = (tools() as { name: string; parameters: { required: string[]; properties: Record<string, unknown> } }[]).find(
        (t) => t.name === 'search_tasks',
      )!;
      const keys = Object.keys(tool.parameters.properties);
      expect(keys.every((k) => tool.parameters.required.includes(k))).toBe(true);
    });
  });

  // ── history ──────────────────────────────────────────────────────────────

  describe('history', () => {
    it('returns items from the repository in ascending order', async () => {
      const msg1 = makeSavedMessage({ id: 'msg-1', createdAt: new Date('2025-01-01'), role: 'user', content: 'Hi' });
      const msg2 = makeSavedMessage({ id: 'msg-2', createdAt: new Date('2025-01-02'), role: 'assistant', content: 'Hello' });
      chatRepo.find.mockResolvedValue([msg2, msg1]); // DESC from DB

      const result = await service.history(USER, 20);

      // Service reverses the DESC result to get ascending order
      expect(result.items).toHaveLength(2);
      expect(result.items[0].id).toBe('msg-1');
      expect(result.items[1].id).toBe('msg-2');
    });

    it('returns empty items when no messages exist', async () => {
      chatRepo.find.mockResolvedValue([]);
      const result = await service.history(USER, 20);
      expect(result.items).toHaveLength(0);
      expect(result.nextCursor).toBeNull();
    });
  });

  // ── buildOpenAiInstructions ───────────────────────────────────────────────

  describe('buildOpenAiInstructions', () => {
    const instructions = (members: unknown[] = []) =>
      (
        service as unknown as {
          buildOpenAiInstructions(u: AuthenticatedUser, members?: unknown[]): string;
        }
      ).buildOpenAiInstructions(USER, members as never);

    it('includes the user name and role', () => {
      const result = instructions();
      expect(result).toContain('Alice Smith');
      expect(result).toContain(Role.Admin);
    });

    it('includes team member names when provided', () => {
      const result = instructions([
        { id: 'u2', firstName: 'Bob', lastName: 'Jones', email: 'bob@example.com', role: Role.Viewer },
      ] as never);
      expect(result).toContain('Bob Jones');
    });

    it('includes guardrail about not claiming access outside tool results', () => {
      expect(instructions()).toContain('Never claim access to tasks outside tool results');
    });

    it('includes instruction to always use prepare_delete_task', () => {
      expect(instructions()).toContain('prepare_delete_task');
    });
  });
});
