import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ChatHistoryResponseDto, ChatMessageDto, ChatStreamEvent } from '@turbovets/data';
import { Observable } from 'rxjs';
import { API_BASE_URL } from './api.config';

const TOKEN_KEY = 'tv-access-token';

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);

  ask(message: string) {
    return this.http.post<ChatMessageDto>(`${API_BASE_URL}/chat/ask`, { message });
  }

  askStream(message: string): Observable<ChatStreamEvent> {
    return new Observable((observer) => {
      const token = localStorage.getItem(TOKEN_KEY) ?? '';
      const url = `${API_BASE_URL}/chat/stream?message=${encodeURIComponent(message)}`;

      const controller = new AbortController();

      fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok || !response.body) {
            throw new Error(`Stream request failed: ${response.status}`);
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

                const raw = line.slice(6).trim();
                if (!raw || raw === '[DONE]') {
                  continue;
                }

                try {
                  observer.next(JSON.parse(raw) as ChatStreamEvent);
                } catch {
                  // skip malformed events
                }
              }
            }
          } finally {
            reader.releaseLock();
          }

          observer.complete();
        })
        .catch((error: unknown) => {
          if ((error as { name?: string }).name !== 'AbortError') {
            observer.error(error);
          }
        });

      return () => controller.abort();
    });
  }

  confirm(actionId: string) {
    return this.http.post<ChatMessageDto>(`${API_BASE_URL}/chat/confirm/${actionId}`, {});
  }

  history(limit = 20, before?: string) {
    const params = new URLSearchParams({
      limit: String(limit),
    });
    if (before) {
      params.set('before', before);
    }

    return this.http.get<ChatHistoryResponseDto>(`${API_BASE_URL}/chat/history?${params.toString()}`);
  }
}
