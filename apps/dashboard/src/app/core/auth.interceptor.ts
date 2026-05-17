import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService } from './auth.service';
import { SettingsService } from './settings.service';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const authService = inject(AuthService);
  const settingsService = inject(SettingsService);
  const token = authService.token();
  const openAiApiKey = settingsService.openAiApiKey();

  const setHeaders: Record<string, string> = {};
  if (token) {
    setHeaders.Authorization = `Bearer ${token}`;
  }
  if (openAiApiKey) {
    setHeaders['x-openai-api-key'] = openAiApiKey;
  }

  if (!Object.keys(setHeaders).length) {
    return next(request);
  }

  return next(
    request.clone({
      setHeaders,
    }),
  );
};
