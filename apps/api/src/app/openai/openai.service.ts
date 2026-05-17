import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type OpenAiResponseItem = {
  type: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  [key: string]: unknown;
};

export type OpenAiToolDefinition = {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict?: boolean;
};

type OpenAiResponsePayload = {
  output?: OpenAiResponseItem[];
  output_text?: string;
};

@Injectable()
export class OpenAiService {
  private readonly logger = new Logger(OpenAiService.name);
  private readonly warnings = new Set<string>();

  constructor(private readonly configService: ConfigService) {}

  isConfigured(apiKeyOverride?: string | null): boolean {
    return Boolean(apiKeyOverride?.trim() || this.configService.get<string>('OPENAI_API_KEY'));
  }

  getChatModel(): string {
    return this.configService.get<string>('OPENAI_MODEL', 'gpt-5.5');
  }

  getEmbeddingModel(): string {
    return this.configService.get<string>(
      'OPENAI_EMBEDDING_MODEL',
      'text-embedding-3-small',
    );
  }

  getEmbeddingDimensions(): number | null {
    const value = this.configService.get<string>('OPENAI_EMBEDDING_DIMENSIONS');
    if (!value) {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  async createEmbeddings(
    input: string[],
    apiKeyOverride?: string | null,
  ): Promise<number[][] | null> {
    if (!this.isConfigured(apiKeyOverride)) {
      this.warnOnce(
        'missing-key',
        'No OpenAI API key is configured. Falling back to local task embeddings.',
      );
      return null;
    }

    try {
      const payload: Record<string, unknown> = {
        model: this.getEmbeddingModel(),
        input,
        encoding_format: 'float',
      };
      const dimensions = this.getEmbeddingDimensions();
      if (dimensions) {
        payload.dimensions = dimensions;
      }

      const response = await this.postJson<{
        data?: Array<{ embedding?: number[] }>;
      }>('/v1/embeddings', payload, apiKeyOverride);

      return (response.data ?? []).map((item) => item.embedding ?? []);
    } catch (error) {
      this.warnOnce(
        'embedding-error',
        `OpenAI embeddings request failed. Falling back to local task embeddings. ${this.describeError(error)}`,
      );
      return null;
    }
  }

  async createResponse(options: {
    instructions: string;
    input: Array<Record<string, unknown>>;
    tools?: OpenAiToolDefinition[];
    maxOutputTokens?: number;
    apiKeyOverride?: string | null;
  }): Promise<OpenAiResponsePayload | null> {
    if (!this.isConfigured(options.apiKeyOverride)) {
      this.warnOnce(
        'missing-key',
        'No OpenAI API key is configured. Falling back to local chat behavior.',
      );
      return null;
    }

    try {
      return await this.postJson<OpenAiResponsePayload>('/v1/responses', {
        model: this.getChatModel(),
        instructions: options.instructions,
        input: options.input,
        tools: options.tools ?? [],
        max_output_tokens: options.maxOutputTokens ?? 700,
      }, options.apiKeyOverride);
    } catch (error) {
      this.warnOnce(
        'response-error',
        `OpenAI response request failed. Falling back to local chat behavior. ${this.describeError(error)}`,
      );
      return null;
    }
  }

  async *streamResponseText(options: {
    instructions: string;
    input: Array<Record<string, unknown>>;
    maxOutputTokens?: number;
    apiKeyOverride?: string | null;
  }): AsyncGenerator<string> {
    if (!this.isConfigured(options.apiKeyOverride)) {
      return;
    }

    const apiKey = options.apiKeyOverride?.trim() || this.configService.get<string>('OPENAI_API_KEY');
    if (!apiKey) {
      return;
    }

    let response: Response;
    try {
      response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.getChatModel(),
          instructions: options.instructions,
          input: options.input,
          stream: true,
          max_output_tokens: options.maxOutputTokens ?? 700,
        }),
      });
    } catch (error) {
      this.logger.warn(`OpenAI streaming request failed: ${this.describeError(error)}`);
      return;
    }

    if (!response.ok || !response.body) {
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) {
            continue;
          }

          const data = line.slice(6).trim();
          if (!data || data === '[DONE]') {
            continue;
          }

          try {
            const event = JSON.parse(data) as Record<string, unknown>;
            if (event['type'] === 'response.output_text.delta') {
              const delta = (event['delta'] as string | undefined) ?? '';
              if (delta) {
                yield delta;
              }
            }
          } catch {
            // skip malformed SSE events
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  private async postJson<T>(
    path: string,
    payload: Record<string, unknown>,
    apiKeyOverride?: string | null,
  ): Promise<T> {
    const apiKey = apiKeyOverride?.trim() || this.configService.get<string>('OPENAI_API_KEY');
    if (!apiKey) {
      throw new Error('Missing OPENAI_API_KEY');
    }

    const response = await fetch(`https://api.openai.com${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(text || `OpenAI request failed with status ${response.status}`);
    }

    return (text ? JSON.parse(text) : {}) as T;
  }

  private warnOnce(key: string, message: string): void {
    if (this.warnings.has(key)) {
      return;
    }

    this.warnings.add(key);
    this.logger.warn(message);
  }

  private describeError(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown OpenAI error';
  }
}
