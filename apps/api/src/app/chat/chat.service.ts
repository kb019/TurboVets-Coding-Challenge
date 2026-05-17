import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  AuthenticatedUser,
  ChatHistoryResponseDto,
  ChatIntent,
  ChatMessageDto,
  ChatStreamEvent,
  ChatTaskSourceDto,
  DraftTaskDto,
  DuplicateTaskCandidateDto,
  OrgMemberDto,
  PendingChatActionDto,
  TaskDto,
  TaskStatus,
} from '../../../../../libs/data/src';
import { Observable } from 'rxjs';
import { LessThan, Repository } from 'typeorm';
import { AiSearchService } from '../ai-search/ai-search.service';
import {
  OpenAiResponseItem,
  OpenAiService,
  OpenAiToolDefinition,
} from '../openai/openai.service';
import { CreateTaskDto } from '../tasks/dto/create-task.dto';
import { UpdateTaskDto } from '../tasks/dto/update-task.dto';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { ChatMessage } from './chat-message.entity';
import { PendingChatAction } from './pending-chat-action.entity';

type OpenAiToolState = {
  intent: ChatIntent;
  sources: ChatTaskSourceDto[];
  duplicateCandidates: DuplicateTaskCandidateDto[];
  draftTask: DraftTaskDto | null;
  pendingAction: PendingChatActionDto | null;
  refreshedTasks: boolean;
};

@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(ChatMessage)
    private readonly chatMessagesRepository: Repository<ChatMessage>,
    @InjectRepository(PendingChatAction)
    private readonly pendingActionsRepository: Repository<PendingChatAction>,
    private readonly tasksService: TasksService,
    private readonly usersService: UsersService,
    private readonly aiSearchService: AiSearchService,
    private readonly openAiService: OpenAiService,
  ) {}

  async ask(
    user: AuthenticatedUser,
    message: string,
    openAiApiKey?: string,
  ): Promise<ChatMessageDto> {
    const trimmedMessage = message.trim();
    await this.saveUserMessage(user.id, trimmedMessage);

    const recentMessages = await this.getRecentMessages(user.id);
    if (this.isConfirmationMessage(trimmedMessage)) {
      const latestPendingAction = await this.pendingActionsRepository.findOne({
        where: { userId: user.id },
        order: { createdAt: 'DESC' },
      });
      if (latestPendingAction) {
        return this.executePendingAction(user, latestPendingAction, trimmedMessage);
      }
    }

    const openAiReply = await this.handleWithOpenAi(
      user,
      trimmedMessage,
      recentMessages,
      openAiApiKey,
    );
    if (openAiReply) {
      return openAiReply;
    }

    const intent = this.detectIntent(trimmedMessage);
    switch (intent) {
      case 'create_task':
        return this.handleCreateTask(user, trimmedMessage, openAiApiKey);
      case 'update_task':
        return this.handleUpdateTask(user, trimmedMessage, openAiApiKey);
      case 'delete_task':
        return this.handleDeleteTask(user, trimmedMessage, openAiApiKey);
      case 'status_report':
      case 'query':
      case 'unknown':
      default:
        return this.handleQuery(user, trimmedMessage, recentMessages, intent, openAiApiKey);
    }
  }

  async confirmAction(user: AuthenticatedUser, actionId: string): Promise<ChatMessageDto> {
    await this.saveUserMessage(user.id, `Confirm action ${actionId}`);
    const pendingAction = await this.pendingActionsRepository.findOne({
      where: { id: actionId, userId: user.id },
    });
    if (!pendingAction) {
      throw new NotFoundException('Pending action not found');
    }

    return this.executePendingAction(user, pendingAction, 'Confirmed pending action');
  }

  async history(
    user: AuthenticatedUser,
    limit = 20,
    before?: string,
  ): Promise<ChatHistoryResponseDto> {
    const where = before
      ? {
          userId: user.id,
          createdAt: LessThan(new Date(before)),
        }
      : { userId: user.id };

    const items = await this.chatMessagesRepository.find({
      where,
      order: { createdAt: 'DESC' },
      take: Math.min(Math.max(limit, 1), 50),
    });

    return {
      items: items.reverse().map((item) => this.toChatMessageDto(item)),
      nextCursor:
        items.length === Math.min(Math.max(limit, 1), 50)
          ? items[items.length - 1]?.createdAt.toISOString() ?? null
          : null,
    };
  }

  streamAsk(
    user: AuthenticatedUser,
    message: string,
    openAiApiKey?: string,
  ): Observable<ChatStreamEvent> {
    return new Observable((observer) => {
      void (async () => {
        try {
          const trimmedMessage = message.trim();
          if (!trimmedMessage) {
            observer.complete();
            return;
          }

          await this.saveUserMessage(user.id, trimmedMessage);
          const recentMessages = await this.getRecentMessages(user.id);

          if (this.isConfirmationMessage(trimmedMessage)) {
            const latestPendingAction = await this.pendingActionsRepository.findOne({
              where: { userId: user.id },
              order: { createdAt: 'DESC' },
            });
            if (latestPendingAction) {
              const result = await this.executePendingAction(user, latestPendingAction, trimmedMessage);
              observer.next({ type: 'delta', text: result.content });
              observer.next({ type: 'done', message: result });
              observer.complete();
              return;
            }
          }

          let tasks = await this.tasksService.getAccessibleTaskDtos(user);
          const state: OpenAiToolState = {
            intent: this.detectIntent(trimmedMessage),
            sources: [],
            duplicateCandidates: [],
            draftTask: null,
            pendingAction: null,
            refreshedTasks: false,
          };

          const useOpenAi = this.openAiService.isConfigured(openAiApiKey);
          if (useOpenAi) {
            const input = this.toOpenAiConversation(recentMessages);
            if (!input.length) {
              input.push({ role: 'user', content: trimmedMessage });
            }
            const tools = this.buildOpenAiTools();
            const teamMembers = await this.usersService.listInScope(user);

            // Execute tool-calling rounds synchronously (non-streaming)
            for (let step = 0; step < 3; step += 1) {
              const response = await this.openAiService.createResponse({
                instructions: this.buildOpenAiInstructions(user, teamMembers),
                input,
                tools,
                maxOutputTokens: 700,
                apiKeyOverride: openAiApiKey,
              });

              if (!response) {
                break;
              }

              const output = response.output ?? [];
              const toolCalls = output.filter(
                (item): item is OpenAiResponseItem =>
                  item.type === 'function_call' &&
                  typeof item.call_id === 'string' &&
                  typeof item.name === 'string',
              );

              if (!toolCalls.length) {
                // Final text response — strip any leaked tool-call XML then emit
                const raw = response.output_text?.trim() || '';
                const content = this.stripToolCallXml(raw) || this.fallbackOpenAiReply(state);
                const savedMessage = await this.saveAssistantMessage(user.id, {
                  content,
                  intent: state.intent === 'unknown' ? 'query' : state.intent,
                  sources: this.uniqueSources(state.sources),
                  duplicateCandidates: state.duplicateCandidates,
                  draftTask: state.draftTask,
                  pendingAction: state.pendingAction,
                  refreshedTasks: state.refreshedTasks,
                });
                for (const word of content.split(' ')) {
                  observer.next({ type: 'delta', text: word + ' ' });
                }
                observer.next({ type: 'done', message: savedMessage });
                observer.complete();
                return;
              }

              // Execute tool calls and continue loop
              input.push(...output.map((item) => item as Record<string, unknown>));
              for (const toolCall of toolCalls) {
                const result = await this.executeOpenAiToolCall(
                  user,
                  tasks,
                  toolCall,
                  state,
                  openAiApiKey,
                );
                tasks = result.tasks;
                input.push({
                  type: 'function_call_output',
                  call_id: toolCall.call_id,
                  output: JSON.stringify(result.output),
                });
              }
            }

            // Max steps reached — buffer the full synthesis response, strip XML, emit word-by-word
            let streamedText = '';
            for await (const delta of this.openAiService.streamResponseText({
              instructions: this.buildOpenAiInstructions(user, teamMembers),
              input,
              maxOutputTokens: 700,
              apiKeyOverride: openAiApiKey,
            })) {
              streamedText += delta;
            }

            const content = this.stripToolCallXml(streamedText) || this.fallbackOpenAiReply(state);
            const savedMessage = await this.saveAssistantMessage(user.id, {
              content,
              intent: state.intent === 'unknown' ? 'query' : state.intent,
              sources: this.uniqueSources(state.sources),
              duplicateCandidates: state.duplicateCandidates,
              draftTask: state.draftTask,
              pendingAction: state.pendingAction,
              refreshedTasks: state.refreshedTasks,
            });
            for (const word of content.split(' ')) {
              observer.next({ type: 'delta', text: word + ' ' });
            }
            observer.next({ type: 'done', message: savedMessage });
            observer.complete();
            return;
          }

          // No OpenAI — fall back to local logic
          const intent = this.detectIntent(trimmedMessage);
          let fallbackResult: ChatMessageDto;
          switch (intent) {
            case 'create_task':
              fallbackResult = await this.handleCreateTask(user, trimmedMessage, openAiApiKey);
              break;
            case 'update_task':
              fallbackResult = await this.handleUpdateTask(user, trimmedMessage, openAiApiKey);
              break;
            case 'delete_task':
              fallbackResult = await this.handleDeleteTask(user, trimmedMessage, openAiApiKey);
              break;
            default:
              fallbackResult = await this.handleQuery(user, trimmedMessage, recentMessages, intent, openAiApiKey);
          }
          observer.next({ type: 'delta', text: fallbackResult.content });
          observer.next({ type: 'done', message: fallbackResult });
          observer.complete();
        } catch (error) {
          observer.error(error);
        }
      })();
    });
  }

  private async handleWithOpenAi(
    user: AuthenticatedUser,
    message: string,
    recentMessages: ChatMessage[],
    openAiApiKey?: string,
  ): Promise<ChatMessageDto | null> {
    const input = this.toOpenAiConversation(recentMessages);
    if (!input.length) {
      input.push({ role: 'user', content: message });
    }

    let tasks = await this.tasksService.getAccessibleTaskDtos(user);
    const state: OpenAiToolState = {
      intent: this.detectIntent(message),
      sources: [],
      duplicateCandidates: [],
      draftTask: null,
      pendingAction: null,
      refreshedTasks: false,
    };

    const tools = this.buildOpenAiTools();
    const teamMembers = await this.usersService.listInScope(user);

    for (let step = 0; step < 3; step += 1) {
      const response = await this.openAiService.createResponse({
        instructions: this.buildOpenAiInstructions(user, teamMembers),
        input,
        tools,
        maxOutputTokens: 700,
        apiKeyOverride: openAiApiKey,
      });
      if (!response) {
        return null;
      }

      const output = response.output ?? [];
      const toolCalls = output.filter(
        (item): item is OpenAiResponseItem =>
          item.type === 'function_call' &&
          typeof item.call_id === 'string' &&
          typeof item.name === 'string',
      );

      if (!toolCalls.length) {
        const content =
          this.stripToolCallXml(response.output_text?.trim() ?? '') ||
          this.fallbackOpenAiReply(state);
        return this.saveAssistantMessage(user.id, {
          content,
          intent: state.intent === 'unknown' ? 'query' : state.intent,
          sources: this.uniqueSources(state.sources),
          duplicateCandidates: state.duplicateCandidates,
          draftTask: state.draftTask,
          pendingAction: state.pendingAction,
          refreshedTasks: state.refreshedTasks,
        });
      }

      input.push(...output.map((item) => item as Record<string, unknown>));
      for (const toolCall of toolCalls) {
        const result = await this.executeOpenAiToolCall(
          user,
          tasks,
          toolCall,
          state,
          openAiApiKey,
        );
        tasks = result.tasks;
        input.push({
          type: 'function_call_output',
          call_id: toolCall.call_id,
          output: JSON.stringify(result.output),
        });
      }
    }

    return this.saveAssistantMessage(user.id, {
      content: this.fallbackOpenAiReply(state),
      intent: state.intent === 'unknown' ? 'query' : state.intent,
      sources: this.uniqueSources(state.sources),
      duplicateCandidates: state.duplicateCandidates,
      draftTask: state.draftTask,
      pendingAction: state.pendingAction,
      refreshedTasks: state.refreshedTasks,
    });
  }

  private buildOpenAiTools(): OpenAiToolDefinition[] {
    const nullable = (schema: Record<string, unknown>) => ({
      anyOf: [schema, { type: 'null' }],
    });

    return [
      {
        type: 'function',
        name: 'search_tasks',
        description:
          'Retrieve the most relevant tasks the user is allowed to access before answering task-specific questions.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            topK: nullable({ type: 'integer', minimum: 1, maximum: 10 }),
          },
          required: ['query', 'topK'],
          additionalProperties: false,
        },
        strict: true,
      },
      {
        type: 'function',
        name: 'create_task',
        description: 'Create a new task for the current user. Use assigneeName to assign it to a team member by name.',
        parameters: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            description: nullable({ type: 'string' }),
            category: nullable({ type: 'string' }),
            status: nullable({ type: 'string' }),
            assigneeName: nullable({ type: 'string' }),
          },
          required: ['title', 'description', 'category', 'status', 'assigneeName'],
          additionalProperties: false,
        },
        strict: true,
      },
      {
        type: 'function',
        name: 'update_task',
        description: 'Update an existing task by title or task id fragment. Use assigneeName to reassign it.',
        parameters: {
          type: 'object',
          properties: {
            taskReference: { type: 'string' },
            title: nullable({ type: 'string' }),
            description: nullable({ type: 'string' }),
            category: nullable({ type: 'string' }),
            status: nullable({ type: 'string' }),
            assigneeName: nullable({ type: 'string' }),
          },
          required: ['taskReference', 'title', 'description', 'category', 'status', 'assigneeName'],
          additionalProperties: false,
        },
        strict: true,
      },
      {
        type: 'function',
        name: 'prepare_delete_task',
        description:
          'Prepare a task delete action that still requires explicit user confirmation before removal.',
        parameters: {
          type: 'object',
          properties: {
            taskReference: { type: 'string' },
          },
          required: ['taskReference'],
          additionalProperties: false,
        },
        strict: true,
      },
    ];
  }

  private buildOpenAiInstructions(user: AuthenticatedUser, teamMembers?: OrgMemberDto[]): string {
    const teamContext = teamMembers?.length
      ? `Team members available for assignment: ${teamMembers.map((m) => `${m.firstName} ${m.lastName} (id: ${m.id}, role: ${m.role})`).join('; ')}.`
      : '';
    return [
      'You are a secure task management assistant.',
      'Use only the provided tools and their outputs for task facts.',
      'For task-specific questions, call search_tasks before answering.',
      'When answering with task facts, cite task ids directly in the response.',
      'Never claim access to tasks outside tool results.',
      'Use create_task, update_task, and prepare_delete_task when the user asks to mutate tasks.',
      'Never delete a task directly. Always use prepare_delete_task so the application can require confirmation.',
      'When creating or updating a task with an assignee, pass the person\'s name as assigneeName.',
      `The current user is ${user.firstName} ${user.lastName} (${user.role}) in organization ${user.organizationId}.`,
      teamContext,
      'Keep responses concise and practical.',
    ].filter(Boolean).join(' ');
  }

  private async executeOpenAiToolCall(
    user: AuthenticatedUser,
    tasks: TaskDto[],
    toolCall: OpenAiResponseItem,
    state: OpenAiToolState,
    openAiApiKey?: string,
  ): Promise<{ output: Record<string, unknown>; tasks: TaskDto[] }> {
    const args = this.parseToolArguments(toolCall.arguments);

    switch (toolCall.name) {
      case 'search_tasks':
        return this.executeSearchTasksTool(tasks, args, state, openAiApiKey);
      case 'create_task':
        return this.executeCreateTaskTool(user, tasks, args, state, openAiApiKey);
      case 'update_task':
        return this.executeUpdateTaskTool(user, tasks, args, state, openAiApiKey);
      case 'prepare_delete_task':
        return this.executePrepareDeleteTaskTool(user, tasks, args, state, openAiApiKey);
      default:
        return {
          tasks,
          output: {
            status: 'error',
            message: `Unsupported tool call: ${toolCall.name ?? 'unknown'}`,
          },
        };
    }
  }

  private async executeSearchTasksTool(
    tasks: TaskDto[],
    args: Record<string, unknown>,
    state: OpenAiToolState,
    openAiApiKey?: string,
  ): Promise<{ output: Record<string, unknown>; tasks: TaskDto[] }> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const topK =
      typeof args.topK === 'number' && Number.isFinite(args.topK)
        ? Math.max(1, Math.min(10, Math.floor(args.topK)))
        : 5;

    if (!query) {
      return {
        tasks,
        output: {
          status: 'error',
          message: 'Search query was empty.',
          items: [],
        },
      };
    }

    const results = await this.aiSearchService.searchTasks(tasks, query, topK, openAiApiKey);
    state.intent =
      state.intent === 'unknown' ? 'query' : state.intent;
    state.sources = this.uniqueSources([
      ...state.sources,
      ...this.buildSources(results),
    ]);

    return {
      tasks,
      output: {
        status: 'ok',
        items: results.map(({ task, similarity }) => ({
          taskId: task.id,
          title: task.title,
          description: task.description,
          category: task.category,
          status: task.status,
          ownerName: task.ownerName,
          similarity: Number(similarity.toFixed(2)),
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
        })),
      },
    };
  }

  private async executeCreateTaskTool(
    user: AuthenticatedUser,
    tasks: TaskDto[],
    args: Record<string, unknown>,
    state: OpenAiToolState,
    openAiApiKey?: string,
  ): Promise<{ output: Record<string, unknown>; tasks: TaskDto[] }> {
    state.intent = 'create_task';

    const title = typeof args.title === 'string' ? args.title.trim() : '';
    const description =
      typeof args.description === 'string' ? args.description.trim() : title;
    const category =
      typeof args.category === 'string' && args.category.trim()
        ? this.toTitleCase(args.category.trim())
        : 'General';
    const status = this.parseTaskStatus(args.status);
    const assigneeId = await this.resolveAssigneeName(user, args.assigneeName);

    if (!title) {
      state.draftTask = null;
      return {
        tasks,
        output: {
          status: 'error',
          message: 'The task title was missing.',
        },
      };
    }

    const draft: CreateTaskDto = {
      title: this.toTitleCase(title),
      description,
      category,
      status: status ?? TaskStatus.Todo,
      assigneeId,
    };

    try {
      const createdTask = await this.tasksService.create(user, draft, undefined, openAiApiKey);
      const refreshedTasks = await this.tasksService.getAccessibleTaskDtos(user);
      state.sources = [this.sourceFromTask(createdTask, 1)];
      state.duplicateCandidates = [];
      state.draftTask = this.toDraftTask(createdTask);
      state.pendingAction = null;
      state.refreshedTasks = true;

      return {
        tasks: refreshedTasks,
        output: {
          status: 'created',
          task: this.serializeTask(createdTask),
        },
      };
    } catch (error) {
      if (error instanceof ConflictException) {
        const response = error.getResponse() as {
          candidates?: DuplicateTaskCandidateDto[];
        };
        state.duplicateCandidates = response.candidates ?? [];
        state.draftTask = this.toDraftTask(draft);
        state.pendingAction = null;
        return {
          tasks,
          output: {
            status: 'duplicate_candidates',
            candidates: state.duplicateCandidates,
            draftTask: state.draftTask,
          },
        };
      }

      if (error instanceof ForbiddenException) {
        return {
          tasks,
          output: {
            status: 'forbidden',
            message: 'The current user cannot create tasks.',
          },
        };
      }

      throw error;
    }
  }

  private async executeUpdateTaskTool(
    user: AuthenticatedUser,
    tasks: TaskDto[],
    args: Record<string, unknown>,
    state: OpenAiToolState,
    openAiApiKey?: string,
  ): Promise<{ output: Record<string, unknown>; tasks: TaskDto[] }> {
    state.intent = 'update_task';

    const taskReference =
      typeof args.taskReference === 'string' ? args.taskReference.trim() : '';
    if (!taskReference) {
      return {
        tasks,
        output: {
          status: 'error',
          message: 'The task reference was missing.',
        },
      };
    }

    const task = await this.tasksService.findTaskForChat(user, taskReference, openAiApiKey);
    if (!task) {
      return {
        tasks,
        output: {
          status: 'not_found',
          message: 'No accessible task matched that request.',
        },
      };
    }

    const patch: UpdateTaskDto = {};
    if (typeof args.title === 'string' && args.title.trim()) {
      patch.title = this.toTitleCase(args.title.trim());
    }
    if (typeof args.description === 'string') {
      patch.description = args.description.trim();
    }
    if (typeof args.category === 'string' && args.category.trim()) {
      patch.category = this.toTitleCase(args.category.trim());
    }
    const status = this.parseTaskStatus(args.status);
    if (status) {
      patch.status = status;
    }
    if (typeof args.assigneeName === 'string' && args.assigneeName.trim()) {
      patch.assigneeId = await this.resolveAssigneeName(user, args.assigneeName);
    }

    if (!Object.keys(patch).length) {
      return {
        tasks,
        output: {
          status: 'error',
          message: 'No task fields were provided to update.',
        },
      };
    }

    try {
      const updatedTask = await this.tasksService.update(user, task.id, patch, openAiApiKey);
      const refreshedTasks = await this.tasksService.getAccessibleTaskDtos(user);
      state.sources = [this.sourceFromTask(updatedTask, 1)];
      state.draftTask = this.toDraftTask(updatedTask);
      state.pendingAction = null;
      state.refreshedTasks = true;

      return {
        tasks: refreshedTasks,
        output: {
          status: 'updated',
          task: this.serializeTask(updatedTask),
        },
      };
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return {
          tasks,
          output: {
            status: 'forbidden',
            message: 'The current user cannot update that task.',
          },
        };
      }

      throw error;
    }
  }

  private async executePrepareDeleteTaskTool(
    user: AuthenticatedUser,
    tasks: TaskDto[],
    args: Record<string, unknown>,
    state: OpenAiToolState,
    openAiApiKey?: string,
  ): Promise<{ output: Record<string, unknown>; tasks: TaskDto[] }> {
    state.intent = 'delete_task';

    const taskReference =
      typeof args.taskReference === 'string' ? args.taskReference.trim() : '';
    if (!taskReference) {
      return {
        tasks,
        output: {
          status: 'error',
          message: 'The task reference was missing.',
        },
      };
    }

    const task = await this.tasksService.findTaskForChat(user, taskReference, openAiApiKey);
    if (!task) {
      return {
        tasks,
        output: {
          status: 'not_found',
          message: 'No accessible task matched that delete request.',
        },
      };
    }

    const pendingAction = await this.pendingActionsRepository.save(
      this.pendingActionsRepository.create({
        userId: user.id,
        action: 'delete_task',
        taskId: task.id,
        taskTitle: task.title,
        prompt: `Delete ${task.title}`,
      }),
    );

    state.sources = [this.sourceFromTask(task, 1)];
    state.pendingAction = {
      id: pendingAction.id,
      action: 'delete_task',
      prompt: pendingAction.prompt,
      taskId: task.id,
      taskTitle: task.title,
    };
    state.draftTask = null;

    return {
      tasks,
      output: {
        status: 'awaiting_confirmation',
        task: this.serializeTask(task),
        pendingAction: state.pendingAction,
      },
    };
  }

  private parseToolArguments(value: unknown): Record<string, unknown> {
    if (typeof value !== 'string' || !value.trim()) {
      return {};
    }

    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  private toOpenAiConversation(
    recentMessages: ChatMessage[],
  ): Array<Record<string, unknown>> {
    return recentMessages.slice(-10).map((entry) => ({
      role: entry.role,
      content: entry.content,
    }));
  }

  private fallbackOpenAiReply(state: OpenAiToolState): string {
    if (state.pendingAction) {
      return `Delete ${state.pendingAction.taskTitle}? Confirm before I remove it.`;
    }

    if (state.duplicateCandidates.length) {
      return 'I found similar existing tasks. Review the candidates below and either merge or create the new task anyway.';
    }

    if (state.intent === 'create_task' && state.draftTask) {
      return `I created ${state.draftTask.title} as ${this.presentStatus(state.draftTask.status)}.`;
    }

    if (state.intent === 'update_task' && state.sources[0]) {
      return `I updated ${state.sources[0].title}.`;
    }

    if (state.sources.length) {
      return `I found ${state.sources.length} relevant task${state.sources.length === 1 ? '' : 's'}.`;
    }

    return 'I could not complete that request from the current task context.';
  }

  private async handleQuery(
    user: AuthenticatedUser,
    message: string,
    recentMessages: ChatMessage[],
    intent: ChatIntent,
    openAiApiKey?: string,
  ): Promise<ChatMessageDto> {
    const tasks = await this.tasksService.getAccessibleTaskDtos(user);
    const expandedMessage = this.expandMessageWithMemory(message, recentMessages);
    const searchResults = await this.aiSearchService.searchTasks(tasks, expandedMessage, 5, openAiApiKey);
    const sources = this.buildSources(
      searchResults.length ? searchResults : this.fallbackSources(tasks),
    );
    const answer = this.composeQueryAnswer(message, tasks, sources);

    return this.saveAssistantMessage(user.id, {
      content: answer,
      intent,
      sources,
      duplicateCandidates: [],
      draftTask: null,
      pendingAction: null,
      refreshedTasks: false,
    });
  }

  private async handleCreateTask(
    user: AuthenticatedUser,
    message: string,
    openAiApiKey?: string,
  ): Promise<ChatMessageDto> {
    const draft = this.extractCreateDraft(message);
    if (!draft.title) {
      return this.saveAssistantMessage(user.id, {
        content: 'I could not determine the task title. Rephrase the request with the task you want created.',
        intent: 'create_task',
        sources: [],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: false,
      });
    }

    try {
      const createdTask = await this.tasksService.create(user, draft, undefined, openAiApiKey);
      return this.saveAssistantMessage(user.id, {
        content: `I created ${createdTask.title} as ${this.presentStatus(createdTask.status)}.`,
        intent: 'create_task',
        sources: [this.sourceFromTask(createdTask, 1)],
        duplicateCandidates: [],
        draftTask: this.toDraftTask(createdTask),
        pendingAction: null,
        refreshedTasks: true,
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        const response = error.getResponse() as {
          candidates?: DuplicateTaskCandidateDto[];
        };
        return this.saveAssistantMessage(user.id, {
          content: 'I found similar existing tasks. Review the candidates below and either merge or create the new task anyway.',
          intent: 'create_task',
          sources: [],
          duplicateCandidates: response.candidates ?? [],
          draftTask: this.toDraftTask(draft),
          pendingAction: null,
          refreshedTasks: false,
        });
      }

      if (error instanceof ForbiddenException) {
        return this.saveAssistantMessage(user.id, {
          content: 'Your current role does not have permission to create tasks.',
          intent: 'create_task',
          sources: [],
          duplicateCandidates: [],
          draftTask: this.toDraftTask(draft),
          pendingAction: null,
          refreshedTasks: false,
        });
      }

      throw error;
    }
  }

  private async handleUpdateTask(
    user: AuthenticatedUser,
    message: string,
    openAiApiKey?: string,
  ): Promise<ChatMessageDto> {
    const task = await this.tasksService.findTaskForChat(user, message, openAiApiKey);
    if (!task) {
      return this.saveAssistantMessage(user.id, {
        content: 'I could not find a matching task to update in your accessible workspace.',
        intent: 'update_task',
        sources: [],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: false,
      });
    }

    const patch = this.extractUpdatePatch(message, task);
    if (!Object.keys(patch).length) {
      return this.saveAssistantMessage(user.id, {
        content: 'I found the task, but I could not determine what should be changed.',
        intent: 'update_task',
        sources: [this.sourceFromTask(task, 1)],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: false,
      });
    }

    try {
      const updatedTask = await this.tasksService.update(user, task.id, patch, openAiApiKey);
      return this.saveAssistantMessage(user.id, {
        content: `I updated ${updatedTask.title}.`,
        intent: 'update_task',
        sources: [this.sourceFromTask(updatedTask, 1)],
        duplicateCandidates: [],
        draftTask: this.toDraftTask(updatedTask),
        pendingAction: null,
        refreshedTasks: true,
      });
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return this.saveAssistantMessage(user.id, {
          content: 'You do not have permission to update that task.',
          intent: 'update_task',
          sources: [this.sourceFromTask(task, 1)],
          duplicateCandidates: [],
          draftTask: null,
          pendingAction: null,
          refreshedTasks: false,
        });
      }

      throw error;
    }
  }

  private async handleDeleteTask(
    user: AuthenticatedUser,
    message: string,
    openAiApiKey?: string,
  ): Promise<ChatMessageDto> {
    const task = await this.tasksService.findTaskForChat(user, message, openAiApiKey);
    if (!task) {
      return this.saveAssistantMessage(user.id, {
        content: 'I could not find a matching task to delete in your accessible workspace.',
        intent: 'delete_task',
        sources: [],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: false,
      });
    }

    const pendingAction = await this.pendingActionsRepository.save(
      this.pendingActionsRepository.create({
        userId: user.id,
        action: 'delete_task',
        taskId: task.id,
        taskTitle: task.title,
        prompt: `Delete ${task.title}`,
      }),
    );

    return this.saveAssistantMessage(user.id, {
      content: `Delete ${task.title}? Confirm before I remove it.`,
      intent: 'delete_task',
      sources: [this.sourceFromTask(task, 1)],
      duplicateCandidates: [],
      draftTask: null,
      pendingAction: {
        id: pendingAction.id,
        action: 'delete_task',
        prompt: pendingAction.prompt,
        taskId: task.id,
        taskTitle: task.title,
      },
      refreshedTasks: false,
    });
  }

  private async executePendingAction(
    user: AuthenticatedUser,
    pendingAction: PendingChatAction,
    _confirmationMessage: string,
  ): Promise<ChatMessageDto> {
    if (pendingAction.action === 'delete_task') {
      const task = await this.tasksService.findTaskForChat(user, pendingAction.taskTitle);
      if (!task) {
        await this.pendingActionsRepository.delete({ id: pendingAction.id });
        return this.saveAssistantMessage(user.id, {
          content: 'The task tied to that pending delete could not be found anymore.',
          intent: 'delete_task',
          sources: [],
          duplicateCandidates: [],
          draftTask: null,
          pendingAction: null,
          refreshedTasks: false,
        });
      }

      await this.tasksService.remove(user, pendingAction.taskId);
      await this.pendingActionsRepository.delete({ id: pendingAction.id });
      return this.saveAssistantMessage(user.id, {
        content: `I deleted ${pendingAction.taskTitle}.`,
        intent: 'delete_task',
        sources: [this.sourceFromTask(task, 1)],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: true,
      });
    }

    throw new NotFoundException('Pending action type is not supported');
  }

  private composeQueryAnswer(
    message: string,
    tasks: TaskDto[],
    sources: ChatTaskSourceDto[],
  ): string {
    if (!sources.length) {
      return 'I could not find any relevant tasks in the records you are allowed to access.';
    }

    const normalizedMessage = message.toLowerCase();
    const sourceTasks = sources
      .map((source) => tasks.find((task) => task.id === source.taskId))
      .filter((task): task is TaskDto => Boolean(task));

    if (/(finished|done|completed|closed)/i.test(normalizedMessage)) {
      const completedTasks = sourceTasks.filter((task) => task.status === TaskStatus.Done);
      if (!completedTasks.length) {
        return 'I did not find completed tasks that clearly match that request in the retrieved context.';
      }

      return `I found ${completedTasks.length} completed task${completedTasks.length === 1 ? '' : 's'}: ${completedTasks
        .map((task) => `${task.title} (${this.issueKey(task.id)})`)
        .join(', ')}.`;
    }

    if (/(progress|status report|summary|summarize|accomplished|team)/i.test(normalizedMessage)) {
      const counts = {
        todo: sourceTasks.filter((task) => task.status === TaskStatus.Todo).length,
        inProgress: sourceTasks.filter((task) => task.status === TaskStatus.InProgress).length,
        done: sourceTasks.filter((task) => task.status === TaskStatus.Done).length,
      };

      return `Across the most relevant tasks, ${counts.done} are done, ${counts.inProgress} are in progress, and ${counts.todo} are still to do. Key items: ${sourceTasks
        .slice(0, 3)
        .map((task) => `${task.title} (${this.issueKey(task.id)})`)
        .join(', ')}.`;
    }

    return `I found ${sources.length} relevant task${sources.length === 1 ? '' : 's'}: ${sourceTasks
      .map((task) => `${task.title} (${this.issueKey(task.id)})`)
      .join(', ')}.`;
  }

  private buildSources(
    results: Array<{ task: TaskDto; similarity: number }>,
  ): ChatTaskSourceDto[] {
    return results.map(({ task, similarity }) => this.sourceFromTask(task, similarity));
  }

  private fallbackSources(tasks: TaskDto[]): Array<{ task: TaskDto; similarity: number }> {
    return [...tasks]
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, 5)
      .map((task) => ({ task, similarity: 0.2 }));
  }

  private stripToolCallXml(text: string): string {
    return text
      .replace(/<tool_call[\s\S]*?<\/tool_call>/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  private async resolveAssigneeName(
    user: AuthenticatedUser,
    nameArg: unknown,
  ): Promise<string | null> {
    if (typeof nameArg !== 'string' || !nameArg.trim()) {
      return null;
    }

    const name = nameArg.trim().toLowerCase();
    const members = await this.usersService.listInScope(user);
    const match =
      members.find((m) => `${m.firstName} ${m.lastName}`.toLowerCase() === name) ??
      members.find((m) => m.firstName.toLowerCase() === name) ??
      members.find((m) => m.lastName.toLowerCase() === name);

    return match?.id ?? null;
  }

  private detectIntent(message: string): ChatIntent {
    if (/(create|add|new task|remind me to|open a task|log a task)/i.test(message)) {
      return 'create_task';
    }

    if (/(delete|remove|drop)\b/i.test(message)) {
      return 'delete_task';
    }

    if (/(update|move|mark|set|change|rename)\b/i.test(message)) {
      return 'update_task';
    }

    if (/(summary|summarize|status report|standup|accomplished|progress)/i.test(message)) {
      return 'status_report';
    }

    if (message.endsWith('?') || /(show|what|which|list|find|search)/i.test(message)) {
      return 'query';
    }

    return 'unknown';
  }

  private extractCreateDraft(message: string): CreateTaskDto {
    const title =
      message.match(/"(.*?)"/)?.[1] ??
      message.match(/(?:create|add|make)\s+(?:a\s+)?(?:new\s+)?task(?:\s+to)?\s+(.+)/i)?.[1] ??
      message.match(/remind me to\s+(.+)/i)?.[1] ??
      '';

    return {
      title: this.toTitleCase(title.replace(/\.$/, '').trim()),
      description: message.trim(),
      category: this.extractCategory(message),
      status: this.extractStatus(message) ?? TaskStatus.Todo,
    };
  }

  private extractUpdatePatch(message: string, task: TaskDto): UpdateTaskDto {
    const patch: UpdateTaskDto = {};
    const status = this.extractStatus(message);
    if (status && status !== task.status) {
      patch.status = status;
    }

    const renameMatch = message.match(/rename .* to "(.*?)"/i) ?? message.match(/rename .* to (.*)/i);
    if (renameMatch?.[1]) {
      patch.title = this.toTitleCase(renameMatch[1].trim());
    }

    const categoryMatch = message.match(/category (?:to|as) ([a-z0-9\s/-]+)/i);
    if (categoryMatch?.[1]) {
      patch.category = this.toTitleCase(categoryMatch[1].trim());
    }

    const descriptionMatch =
      message.match(/description (?:to|as) "(.*?)"/i) ??
      message.match(/description (?:to|as) (.*)/i);
    if (descriptionMatch?.[1]) {
      patch.description = descriptionMatch[1].trim();
    }

    return patch;
  }

  private extractCategory(message: string): string {
    const matchedCategory = message.match(/category (?:to|as) ([a-z0-9\s/-]+)/i)?.[1];
    if (matchedCategory) {
      return this.toTitleCase(matchedCategory.trim());
    }

    if (/(bug|incident|fix)/i.test(message)) {
      return 'Bug';
    }
    if (/(auth|api|frontend|backend|engineering|test|qa)/i.test(message)) {
      return 'Engineering';
    }

    return 'General';
  }

  private extractStatus(message: string): TaskStatus | null {
    if (/(in progress|started|working on)/i.test(message)) {
      return TaskStatus.InProgress;
    }
    if (/(done|completed|closed|finished)/i.test(message)) {
      return TaskStatus.Done;
    }
    if (/(to do|todo|open|ready)/i.test(message)) {
      return TaskStatus.Todo;
    }

    return null;
  }

  private parseTaskStatus(value: unknown): TaskStatus | null {
    if (typeof value !== 'string') {
      return null;
    }

    const normalized = value.trim().toUpperCase().replace(/\s+/g, '_');
    switch (normalized) {
      case 'IN_PROGRESS':
      case 'INPROGRESS':
        return TaskStatus.InProgress;
      case 'DONE':
      case 'COMPLETED':
        return TaskStatus.Done;
      case 'TODO':
      case 'TO_DO':
      case 'OPEN':
        return TaskStatus.Todo;
      case 'BACKLOG':
        return TaskStatus.Backlog;
      default:
        return null;
    }
  }

  private isConfirmationMessage(message: string): boolean {
    return /^(confirm|yes|proceed|delete it|do it)\b/i.test(message.trim());
  }

  private expandMessageWithMemory(message: string, recentMessages: ChatMessage[]): string {
    if (!/\b(that|those|it|them|this)\b/i.test(message)) {
      return message;
    }

    const contextMessages = recentMessages
      .slice(-4)
      .map((entry) => [entry.content, ...(entry.sources ?? []).map((source) => source.title)].join(' '))
      .join(' ');

    return `${message} ${contextMessages}`.trim();
  }

  private async getRecentMessages(userId: string): Promise<ChatMessage[]> {
    const items = await this.chatMessagesRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 10,
    });

    return items.reverse();
  }

  private sourceFromTask(task: TaskDto, similarity: number): ChatTaskSourceDto {
    return {
      taskId: task.id,
      title: task.title,
      similarity: Number(similarity.toFixed(2)),
      status: task.status,
      ownerName: task.ownerName,
    };
  }

  private toDraftTask(task: DraftTaskDto | CreateTaskDto | TaskDto): DraftTaskDto {
    return {
      title: task.title,
      description: task.description ?? '',
      category: task.category,
      status: task.status ?? TaskStatus.Todo,
    };
  }

  private serializeTask(task: TaskDto): Record<string, unknown> {
    return {
      taskId: task.id,
      title: task.title,
      description: task.description,
      category: task.category,
      status: task.status,
      ownerName: task.ownerName,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };
  }

  private uniqueSources(sources: ChatTaskSourceDto[]): ChatTaskSourceDto[] {
    const seen = new Set<string>();
    return sources.filter((source) => {
      if (seen.has(source.taskId)) {
        return false;
      }

      seen.add(source.taskId);
      return true;
    });
  }

  private async saveUserMessage(userId: string, content: string): Promise<void> {
    await this.chatMessagesRepository.save(
      this.chatMessagesRepository.create({
        userId,
        role: 'user',
        content,
        intent: null,
        sources: [],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: false,
      }),
    );
  }

  private async saveAssistantMessage(
    userId: string,
    payload: Omit<ChatMessageDto, 'id' | 'role' | 'createdAt'>,
  ): Promise<ChatMessageDto> {
    const message = await this.chatMessagesRepository.save(
      this.chatMessagesRepository.create({
        userId,
        role: 'assistant',
        content: payload.content,
        intent: payload.intent,
        sources: payload.sources,
        duplicateCandidates: payload.duplicateCandidates,
        draftTask: payload.draftTask,
        pendingAction: payload.pendingAction,
        refreshedTasks: payload.refreshedTasks,
      }),
    );

    return this.toChatMessageDto(message);
  }

  private toChatMessageDto(message: ChatMessage): ChatMessageDto {
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      intent: message.intent,
      sources: message.sources ?? [],
      duplicateCandidates: message.duplicateCandidates ?? [],
      draftTask: message.draftTask ?? null,
      pendingAction: message.pendingAction ?? null,
      refreshedTasks: message.refreshedTasks,
      createdAt: message.createdAt.toISOString(),
    };
  }

  private presentStatus(status: TaskStatus): string {
    switch (status) {
      case TaskStatus.InProgress:
        return 'In Progress';
      case TaskStatus.Done:
        return 'Done';
      case TaskStatus.Backlog:
      case TaskStatus.Todo:
      default:
        return 'To Do';
    }
  }

  private issueKey(taskId: string): string {
    return `TASK-${taskId.slice(0, 4).toUpperCase()}`;
  }

  private toTitleCase(input: string): string {
    if (!input) {
      return '';
    }

    return input
      .split(' ')
      .filter(Boolean)
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join(' ');
  }
}
