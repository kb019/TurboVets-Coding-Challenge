import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { CreateUserRequestDto, OrgMemberDto } from '@turbovets/data';
import { API_BASE_URL } from './api.config';

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<OrgMemberDto[]>(`${API_BASE_URL}/users`);
  }

  create(dto: CreateUserRequestDto) {
    return this.http.post<OrgMemberDto>(`${API_BASE_URL}/users`, dto);
  }
}
