import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { OrgHierarchyNodeDto } from '@turbovets/data';
import { Observable } from 'rxjs';
import { API_BASE_URL } from './api.config';

@Injectable({ providedIn: 'root' })
export class OrganizationsService {
  private readonly http = inject(HttpClient);

  hierarchy(): Observable<OrgHierarchyNodeDto[]> {
    return this.http.get<OrgHierarchyNodeDto[]>(`${API_BASE_URL}/organizations/hierarchy`);
  }
}
