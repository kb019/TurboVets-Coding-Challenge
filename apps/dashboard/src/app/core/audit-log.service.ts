import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { AuditLogDto, AuditLogListResponseDto } from '@turbovets/data';
import { API_BASE_URL } from './api.config';

@Injectable({ providedIn: 'root' })
export class AuditLogService {
  private readonly http = inject(HttpClient);

  list(page = 1, limit = 20) {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });

    return this.http.get<AuditLogListResponseDto | AuditLogDto[]>(`${API_BASE_URL}/audit-log?${params.toString()}`);
  }
}
