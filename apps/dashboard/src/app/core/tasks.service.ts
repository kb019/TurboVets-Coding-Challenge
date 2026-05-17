import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { DuplicateTaskCandidateDto, TaskDto, TaskStatus } from '@turbovets/data';
import { API_BASE_URL } from './api.config';

export interface TaskFilters {
  status: '' | TaskStatus;
  search: string;
}

@Injectable({ providedIn: 'root' })
export class TasksService {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<TaskDto[]>(`${API_BASE_URL}/tasks`);
  }

  create(task: {
    title: string;
    description?: string;
    category: string;
    status?: TaskStatus;
  }, options?: { skipDuplicateCheck?: boolean }) {
    const suffix = options?.skipDuplicateCheck ? '?skipDuplicateCheck=true' : '';
    return this.http.post<TaskDto>(`${API_BASE_URL}/tasks${suffix}`, task);
  }

  previewDuplicates(task: {
    title: string;
    description?: string;
    category: string;
    status?: TaskStatus;
  }) {
    return this.http.post<DuplicateTaskCandidateDto[]>(`${API_BASE_URL}/tasks/duplicate-check`, task);
  }

  mergeDuplicate(payload: {
    targetTaskId: string;
    title: string;
    description?: string;
    category: string;
  }) {
    return this.http.post<TaskDto>(`${API_BASE_URL}/tasks/merge-duplicate`, payload);
  }

  update(taskId: string, patch: Partial<TaskDto>) {
    return this.http.put<TaskDto>(`${API_BASE_URL}/tasks/${taskId}`, patch);
  }

  remove(taskId: string) {
    return this.http.delete<void>(`${API_BASE_URL}/tasks/${taskId}`);
  }

  filter(tasks: TaskDto[], filters: TaskFilters): TaskDto[] {
    const normalizedSearch = filters.search.trim().toLowerCase();
    return tasks
      .filter((task) => !filters.status || task.status === filters.status)
      .filter((task) => {
        if (!normalizedSearch) {
          return true;
        }

        return [task.title, task.description ?? '', task.ownerName]
          .join(' ')
          .toLowerCase()
          .includes(normalizedSearch);
      })
      .sort((left, right) => left.sortOrder - right.sortOrder)
      .map((task) => ({ ...task }));
  }

  statusBuckets(tasks: TaskDto[]) {
    return Object.values(TaskStatus).map((status) => ({
      status,
      count: tasks.filter((task) => task.status === status).length,
    }));
  }
}
