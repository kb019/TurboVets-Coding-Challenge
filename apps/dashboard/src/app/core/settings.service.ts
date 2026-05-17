import { Injectable, signal } from '@angular/core';

const OPENAI_API_KEY_STORAGE_KEY = 'tv-openai-api-key';

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly openAiApiKeyState = signal(localStorage.getItem(OPENAI_API_KEY_STORAGE_KEY) ?? '');

  readonly openAiApiKey = this.openAiApiKeyState.asReadonly();

  saveOpenAiApiKey(value: string): void {
    const trimmedValue = value.trim();
    if (trimmedValue) {
      localStorage.setItem(OPENAI_API_KEY_STORAGE_KEY, trimmedValue);
    } else {
      localStorage.removeItem(OPENAI_API_KEY_STORAGE_KEY);
    }

    this.openAiApiKeyState.set(trimmedValue);
  }

  clearOpenAiApiKey(): void {
    localStorage.removeItem(OPENAI_API_KEY_STORAGE_KEY);
    this.openAiApiKeyState.set('');
  }
}
