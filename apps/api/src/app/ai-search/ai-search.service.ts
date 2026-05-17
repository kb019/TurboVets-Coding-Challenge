import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { ChromaClient, Collection, registerEmbeddingFunction } from 'chromadb';

class PrecomputedEmbeddingFunction {
  readonly name = 'precomputed';
  async generate(texts: string[]): Promise<number[][]> {
    return texts.map(() => []);
  }
  getConfig(): Record<string, unknown> {
    return {};
  }
  static buildFromConfig(): PrecomputedEmbeddingFunction {
    return new PrecomputedEmbeddingFunction();
  }
}

try {
  registerEmbeddingFunction('precomputed', PrecomputedEmbeddingFunction as never);
} catch {
  // Already registered on hot reload
}
import { DuplicateTaskCandidateDto, TaskDto } from '../../../../../libs/data/src';
import { In, Repository } from 'typeorm';
import { OpenAiService } from '../openai/openai.service';
import { Task } from '../tasks/task.entity';
import { TaskEmbedding } from './task-embedding.entity';

type SearchResult = {
  task: TaskDto;
  similarity: number;
};

const LOCAL_EMBEDDING_DIMENSIONS = 256;

@Injectable()
export class AiSearchService implements OnModuleInit {
  private readonly logger = new Logger(AiSearchService.name);
  private chromaUrl = 'http://localhost:8000';
  private chromaCollectionName = 'tasks_openai_v1';
  private chromaClient: ChromaClient | null = null;
  private collection: Collection | null = null;
  private chromaWarningLogged = false;

  constructor(
    @InjectRepository(TaskEmbedding)
    private readonly embeddingsRepository: Repository<TaskEmbedding>,
    @InjectRepository(Task)
    private readonly tasksRepository: Repository<Task>,
    private readonly configService: ConfigService,
    private readonly openAiService: OpenAiService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.chromaUrl = this.configService.get<string>(
      'CHROMA_URL',
      'http://localhost:8000',
    );
    this.chromaCollectionName = this.configService.get<string>(
      'CHROMA_COLLECTION_NAME',
      'tasks_openai_v1',
    );
    await this.initializeChroma();

    const tasks = await this.tasksRepository.find({
      relations: { owner: true, assignee: true },
    });

    for (const task of tasks) {
      await this.indexTask(this.toTaskDto(task));
    }
  }

  async indexTask(task: TaskDto, openAiApiKey?: string): Promise<void> {
    const content = this.buildTaskDocument(task);
    const tokenWeights = this.createTokenWeights(content);
    const embedding = await this.createEmbedding(content, openAiApiKey);

    await this.embeddingsRepository.save(
      this.embeddingsRepository.create({
        taskId: task.id,
        organizationId: task.organizationId,
        ownerId: task.ownerId,
        content,
        embedding,
        tokenWeights,
      }),
    );

    const collection = await this.getCollection();
    if (!collection) {
      return;
    }

    try {
      await collection.upsert({
        ids: [task.id],
        embeddings: [embedding],
        documents: [content],
        metadatas: [
          {
            organizationId: task.organizationId,
            ownerId: task.ownerId,
            status: task.status,
            category: task.category,
            title: task.title,
          },
        ],
      });
    } catch (error) {
      this.warnChromaUnavailable(error);
    }
  }

  async removeTask(taskId: string): Promise<void> {
    await this.embeddingsRepository.delete({ taskId });

    const collection = await this.getCollection();
    if (!collection) {
      return;
    }

    try {
      await collection.delete({ ids: [taskId] });
    } catch (error) {
      this.warnChromaUnavailable(error);
    }
  }

  async searchTasks(
    tasks: TaskDto[],
    query: string,
    topK = 5,
    openAiApiKey?: string,
  ): Promise<SearchResult[]> {
    if (!tasks.length) {
      return [];
    }

    const queryEmbedding = await this.createEmbedding(query, openAiApiKey);
    const chromaResults = await this.searchTasksInChroma(tasks, queryEmbedding, topK);
    if (chromaResults.length) {
      return chromaResults;
    }

    return this.searchTasksLocally(tasks, query, queryEmbedding, topK);
  }

  async findPotentialDuplicates(
    tasks: TaskDto[],
    draft: { title: string; description?: string; category: string; status?: string },
    threshold = 0.52,
    excludeTaskId?: string,
    openAiApiKey?: string,
  ): Promise<DuplicateTaskCandidateDto[]> {
    if (!tasks.length) {
      return [];
    }

    const draftDocument = this.createDraftDocument(draft);
    const draftEmbedding = await this.createEmbedding(draftDocument, openAiApiKey);

    const chromaCandidates = await this.findPotentialDuplicatesInChroma(
      tasks,
      draft,
      draftEmbedding,
      threshold,
      excludeTaskId,
    );
    if (chromaCandidates.length) {
      return chromaCandidates;
    }

    return this.findPotentialDuplicatesLocally(
      tasks,
      draft,
      draftDocument,
      draftEmbedding,
      threshold,
      excludeTaskId,
    );
  }

  buildTaskDocument(task: TaskDto): string {
    return [
      `[Title] ${task.title}`,
      `[Description] ${task.description ?? ''}`,
      `[Category] ${task.category}`,
      `[Status] ${task.status}`,
      `[Created] ${task.createdAt}`,
      `[Assignee] ${task.ownerName} (${task.ownerRole})`,
    ].join(' ');
  }

  private async searchTasksInChroma(
    tasks: TaskDto[],
    queryEmbedding: number[],
    topK: number,
  ): Promise<SearchResult[]> {
    const collection = await this.getCollection();
    if (!collection) {
      return [];
    }

    try {
      const taskMap = new Map(tasks.map((task) => [task.id, task]));
      const response = await collection.query({
        queryEmbeddings: [queryEmbedding],
        ids: tasks.map((task) => task.id),
        nResults: topK,
        include: ['distances'],
      });

      const ids = response.ids[0] ?? [];
      const distances = response.distances[0] ?? [];
      return ids
        .map((taskId, index) => {
          const task = taskMap.get(taskId);
          if (!task) {
            return null;
          }

          return {
            task,
            similarity: this.distanceToSimilarity(distances[index]),
          };
        })
        .filter((entry): entry is SearchResult => Boolean(entry))
        .sort((left, right) => right.similarity - left.similarity);
    } catch (error) {
      this.warnChromaUnavailable(error);
      return [];
    }
  }

  private async searchTasksLocally(
    tasks: TaskDto[],
    query: string,
    queryEmbedding: number[],
    topK: number,
  ): Promise<SearchResult[]> {
    const taskIds = tasks.map((task) => task.id);
    const embeddings = await this.embeddingsRepository.find({
      where: {
        taskId: In(taskIds),
      },
    });

    const embeddingMap = new Map(embeddings.map((entry) => [entry.taskId, entry]));
    const queryWeights = this.createTokenWeights(query);
    const results = tasks
      .map((task) => {
        const storedEmbedding = embeddingMap.get(task.id)?.embedding ?? null;
        const storedWeights =
          embeddingMap.get(task.id)?.tokenWeights ??
          this.createTokenWeights(this.buildTaskDocument(task));
        return {
          task,
          similarity: this.localSimilarity(
            queryEmbedding,
            storedEmbedding,
            queryWeights,
            storedWeights ?? {},
          ),
        };
      })
      .filter((entry) => entry.similarity > 0)
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, topK);

    return results;
  }

  private async findPotentialDuplicatesInChroma(
    tasks: TaskDto[],
    draft: { title: string; description?: string; category: string; status?: string },
    draftEmbedding: number[],
    threshold: number,
    excludeTaskId?: string,
  ): Promise<DuplicateTaskCandidateDto[]> {
    const collection = await this.getCollection();
    if (!collection) {
      return [];
    }

    const eligibleTasks = tasks.filter((task) => task.id !== excludeTaskId);
    if (!eligibleTasks.length) {
      return [];
    }

    try {
      const taskMap = new Map(eligibleTasks.map((task) => [task.id, task]));
      const response = await collection.query({
        queryEmbeddings: [draftEmbedding],
        ids: eligibleTasks.map((task) => task.id),
        nResults: 5,
        include: ['distances'],
      });

      const ids = response.ids[0] ?? [];
      const distances = response.distances[0] ?? [];
      return ids
        .map((taskId, index) => {
          const task = taskMap.get(taskId);
          if (!task) {
            return null;
          }

          const similarity = this.distanceToSimilarity(distances[index]);
          if (similarity < threshold) {
            return null;
          }

          return {
            taskId: task.id,
            title: task.title,
            description: task.description,
            category: task.category,
            status: task.status,
            similarity: Number(similarity.toFixed(2)),
            ownerName: task.ownerName,
          };
        })
        .filter((entry): entry is DuplicateTaskCandidateDto => Boolean(entry))
        .sort((left, right) => right.similarity - left.similarity)
        .slice(0, 3);
    } catch (error) {
      this.warnChromaUnavailable(error);
      return [];
    }
  }

  private async findPotentialDuplicatesLocally(
    tasks: TaskDto[],
    draft: { title: string; description?: string; category: string; status?: string },
    draftDocument: string,
    draftEmbedding: number[],
    threshold: number,
    excludeTaskId?: string,
  ): Promise<DuplicateTaskCandidateDto[]> {
    const draftWeights = this.createTokenWeights(draftDocument);
    const embeddings = await this.embeddingsRepository.find({
      where: {
        taskId: In(tasks.map((task) => task.id)),
      },
    });
    const embeddingMap = new Map(embeddings.map((entry) => [entry.taskId, entry]));

    return tasks
      .filter((task) => task.id !== excludeTaskId)
      .map((task) => {
        const storedEmbedding = embeddingMap.get(task.id)?.embedding ?? null;
        const storedWeights =
          embeddingMap.get(task.id)?.tokenWeights ??
          this.createTokenWeights(this.buildTaskDocument(task));
        return {
          task,
          similarity: this.localSimilarity(
            draftEmbedding,
            storedEmbedding,
            draftWeights,
            storedWeights ?? {},
          ),
        };
      })
      .filter((entry) => entry.similarity >= threshold)
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, 3)
      .map(({ task, similarity }) => ({
        taskId: task.id,
        title: task.title,
        description: task.description,
        category: task.category,
        status: task.status,
        similarity: Number(similarity.toFixed(2)),
        ownerName: task.ownerName,
      }));
  }

  private createDraftDocument(draft: {
    title: string;
    description?: string;
    category: string;
    status?: string;
  }): string {
    return [
      `[Title] ${draft.title}`,
      `[Description] ${draft.description ?? ''}`,
      `[Category] ${draft.category}`,
      `[Status] ${draft.status ?? ''}`,
    ].join(' ');
  }

  private createTokenWeights(input: string): Record<string, number> {
    const tokens = input
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length > 1);

    const counts = new Map<string, number>();
    tokens.forEach((token) => {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    });

    return Object.fromEntries(counts.entries());
  }

  private async createEmbedding(input: string, openAiApiKey?: string): Promise<number[]> {
    const embeddings = await this.openAiService.createEmbeddings([input], openAiApiKey);
    const embedding = embeddings?.[0];
    if (embedding?.length) {
      return embedding;
    }

    return this.createLocalEmbedding(input);
  }

  private createLocalEmbedding(input: string): number[] {
    const vector = new Array<number>(LOCAL_EMBEDDING_DIMENSIONS).fill(0);
    const tokenWeights = this.createTokenWeights(input);

    Object.entries(tokenWeights).forEach(([token, weight]) => {
      const index = this.hashToken(token) % LOCAL_EMBEDDING_DIMENSIONS;
      vector[index] += weight;
    });

    const magnitude = Math.sqrt(vector.reduce((total, value) => total + value ** 2, 0));
    if (!magnitude) {
      return vector;
    }

    return vector.map((value) => value / magnitude);
  }

  private localSimilarity(
    queryEmbedding: number[],
    storedEmbedding: number[] | null,
    queryWeights: Record<string, number>,
    storedWeights: Record<string, number>,
  ): number {
    if (
      storedEmbedding?.length &&
      storedEmbedding.length === queryEmbedding.length
    ) {
      return this.cosineSimilarityFromVectors(queryEmbedding, storedEmbedding);
    }

    return this.cosineSimilarityFromTokenWeights(queryWeights, storedWeights);
  }

  private cosineSimilarityFromTokenWeights(
    left: Record<string, number>,
    right: Record<string, number>,
  ): number {
    const leftKeys = Object.keys(left);
    if (!leftKeys.length) {
      return 0;
    }

    const dot = leftKeys.reduce((total, key) => total + left[key] * (right[key] ?? 0), 0);
    const leftMagnitude = Math.sqrt(leftKeys.reduce((total, key) => total + left[key] ** 2, 0));
    const rightKeys = Object.keys(right);
    const rightMagnitude = Math.sqrt(rightKeys.reduce((total, key) => total + right[key] ** 2, 0));
    if (!leftMagnitude || !rightMagnitude) {
      return 0;
    }

    return dot / (leftMagnitude * rightMagnitude);
  }

  private cosineSimilarityFromVectors(left: number[], right: number[]): number {
    if (!left.length || !right.length || left.length !== right.length) {
      return 0;
    }

    let dot = 0;
    let leftMagnitude = 0;
    let rightMagnitude = 0;
    for (let index = 0; index < left.length; index += 1) {
      dot += left[index] * right[index];
      leftMagnitude += left[index] ** 2;
      rightMagnitude += right[index] ** 2;
    }

    if (!leftMagnitude || !rightMagnitude) {
      return 0;
    }

    return dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
  }

  private hashToken(token: string): number {
    let hash = 0;
    for (let index = 0; index < token.length; index += 1) {
      hash = (hash * 31 + token.charCodeAt(index)) >>> 0;
    }

    return hash;
  }

  private distanceToSimilarity(distance: number | null | undefined): number {
    if (distance === null || distance === undefined) {
      return 0;
    }

    return 1 / (1 + Math.max(distance, 0));
  }

  private async initializeChroma(): Promise<void> {
    try {
      const url = new URL(this.chromaUrl);
      this.chromaClient = new ChromaClient({
        host: url.hostname,
        port: url.port ? Number(url.port) : 8000,
        ssl: url.protocol === 'https:',
      });
      this.collection = await this.chromaClient.getOrCreateCollection({
        name: this.chromaCollectionName,
        embeddingFunction: new PrecomputedEmbeddingFunction(),
      });
      this.chromaWarningLogged = false;
    } catch (error) {
      this.collection = null;
      this.warnChromaUnavailable(error);
    }
  }

  private async getCollection(): Promise<Collection | null> {
    if (this.collection) {
      return this.collection;
    }

    await this.initializeChroma();

    return this.collection;
  }

  private warnChromaUnavailable(error: unknown): void {
    if (this.chromaWarningLogged) {
      return;
    }

    this.chromaWarningLogged = true;
    const message = error instanceof Error ? error.message : 'Unknown Chroma error';
    this.logger.warn(
      `ChromaDB is unavailable at ${this.chromaUrl}. Falling back to the local semantic cache. ${message}`,
    );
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
}
