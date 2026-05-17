import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuditLogDto, AuditLogListResponseDto, ChatMessageDto, ChatStreamEvent, DraftTaskDto, DuplicateTaskCandidateDto, OrgHierarchyNodeDto, OrgMemberDto, Role, TaskDto, TaskStatus } from '@turbovets/data';
import { forkJoin } from 'rxjs';
import { AuditLogService } from '../core/audit-log.service';
import { AuthService } from '../core/auth.service';
import { ChatService } from '../core/chat.service';
import { OrganizationsService } from '../core/organizations.service';
import { TaskFilters, TasksService } from '../core/tasks.service';
import { UsersService } from '../core/users.service';

type BoardColumn = {
  status: TaskStatus;
  title: string;
  tone: 'todo' | 'progress' | 'done';
  tasks: TaskDto[];
};

type AuditLogFilter = 'all' | 'create' | 'update' | 'delete';

@Component({
  selector: 'tv-dashboard-page',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, RouterLinkActive],
  template: `
    <main class="tv-app">
      <header class="tv-topbar">
        <div class="tv-topbar-left">
          <span class="tv-product-badge">T</span>
          <span class="tv-topbar-label">TurboVets Tasks</span>
        </div>

        <div class="tv-topbar-right">
          <button class="tv-create-icon" type="button" aria-label="Create task" (click)="openCreateModal()">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
              <path d="M6.5 1v11M1 6.5h11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
            Create
          </button>
          <button class="tv-ai-toggle" type="button" aria-label="Open AI assistant" (click)="openChatPanel()">
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
              <path d="M6.5 1L7.9 5.1L12 6.5L7.9 7.9L6.5 12L5.1 7.9L1 6.5L5.1 5.1L6.5 1Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
            </svg>
            AI
          </button>
          <span class="tv-avatar">{{ userInitials() }}</span>
        </div>
      </header>

      <div class="tv-layout">
        <div class="tv-main" *ngIf="authService.isAuthenticated(); else loggedOut">
          <aside class="tv-sidebar">
            <div class="tv-sidebar-shell">
              <div class="tv-sidebar-brand">
                <span class="tv-sidebar-brand-badge">TV</span>
                <div>
                  <p class="tv-sidebar-kicker">Workspace</p>
                  <h2 class="tv-sidebar-heading">Task cockpit</h2>
                </div>
              </div>

              <div class="tv-sidebar-card">
                <p class="tv-sidebar-card-label">Shared board</p>
                <strong class="tv-sidebar-card-value">{{ visibleTasks().length }} active tasks</strong>
                <p class="tv-sidebar-card-copy">
                  Track work, open the AI assistant, and move quickly between board sections.
                </p>
              </div>

              <div class="tv-sidebar-group">
                <p class="tv-sidebar-title">Browse</p>
                <button class="tv-sidebar-link" [class.active]="activeSection() === 'overview'" type="button" (click)="scrollToSection('overview')">
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="1" width="5" height="5" rx="1.5" stroke="currentColor" stroke-width="1.4"/><rect x="8" y="1" width="5" height="5" rx="1.5" stroke="currentColor" stroke-width="1.4"/><rect x="1" y="8" width="5" height="5" rx="1.5" stroke="currentColor" stroke-width="1.4"/><rect x="8" y="8" width="5" height="5" rx="1.5" stroke="currentColor" stroke-width="1.4"/></svg>
                  </span>
                  Overview
                </button>
                <button class="tv-sidebar-link" [class.active]="activeSection() === 'board'" type="button" (click)="scrollToSection('board')">
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="1" width="3.5" height="12" rx="1.5" stroke="currentColor" stroke-width="1.4"/><rect x="5.25" y="1" width="3.5" height="12" rx="1.5" stroke="currentColor" stroke-width="1.4"/><rect x="9.5" y="1" width="3.5" height="12" rx="1.5" stroke="currentColor" stroke-width="1.4"/></svg>
                  </span>
                  Board
                </button>
                <button class="tv-sidebar-link" [class.active]="activeSection() === 'filters'" type="button" (click)="scrollToSection('filters')">
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="6" cy="6" r="4.5" stroke="currentColor" stroke-width="1.4"/><path d="M9.5 9.5L13 13" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                  </span>
                  Search
                </button>
                <button class="tv-sidebar-link" [class.active]="activeSection() === 'tasks'" type="button" (click)="scrollToSection('tasks')">
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1 4h12M1 7h12M1 10h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                  </span>
                  Task cards
                </button>
                <button
                  *ngIf="canReadAuditLogs()"
                  class="tv-sidebar-link"
                  [class.active]="activeSection() === 'audit-log'"
                  type="button"
                  (click)="scrollToSection('audit-log')"
                >
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1a6 6 0 1 0 0 12A6 6 0 0 0 7 1ZM7 4v4M7 9.5v.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                  </span>
                  Access logs
                </button>
                <button
                  class="tv-sidebar-link"
                  [class.active]="activeSection() === 'team'"
                  type="button"
                  (click)="scrollToSection('team')"
                >
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="5" cy="4" r="2.5" stroke="currentColor" stroke-width="1.4"/><path d="M1 12c0-2.21 1.79-4 4-4s4 1.79 4 4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10.5" cy="4.5" r="2" stroke="currentColor" stroke-width="1.3"/><path d="M13 12c0-1.657-1.12-3-2.5-3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
                  </span>
                  Team
                </button>
              </div>

              <div class="tv-sidebar-group">
                <p class="tv-sidebar-title">Actions</p>
                <button class="tv-sidebar-link" [class.active]="taskModalOpen()" type="button" (click)="openCreateModal()">
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1v12M1 7h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                  </span>
                  Create task
                </button>
                <button class="tv-sidebar-link" [class.active]="chatPanelOpen()" type="button" (click)="openChatPanel()">
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1L8.2 4.8L12 6L8.2 7.2L7 11L5.8 7.2L2 6L5.8 4.8L7 1Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
                  </span>
                  AI assistant
                </button>
                <a class="tv-sidebar-link" routerLink="/settings" routerLinkActive="active">
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="2" stroke="currentColor" stroke-width="1.4"/><path d="M7 1v1M7 12v1M1 7h1M12 7h1M2.8 2.8l.7.7M10.5 10.5l.7.7M2.8 11.2l.7-.7M10.5 3.5l.7-.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                  </span>
                  Settings
                </a>
                <button class="tv-sidebar-link tv-sidebar-link--danger" type="button" (click)="authService.logout()">
                  <span class="tv-sidebar-nav-icon">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M5 7h8M10 4.5L12.5 7 10 9.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 2H2.5A1.5 1.5 0 0 0 1 3.5v7A1.5 1.5 0 0 0 2.5 12H8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                  </span>
                  Log out
                </button>
              </div>

              <div class="tv-sidebar-user">
                <div>
                  <p class="tv-sidebar-user-name">{{ authService.user()?.firstName }} {{ authService.user()?.lastName }}</p>
                  <p class="tv-sidebar-user-role">{{ authService.user()?.role }}</p>
                </div>
              </div>
            </div>
          </aside>

          <section class="tv-content">
            <p class="tv-breadcrumb">Workspaces / Shared tasks / Board</p>
            <h1 class="tv-page-title">Shared task board</h1>
            <p class="tv-page-copy">
              A compact workflow board used by different organizations and users.
            </p>

            <div class="tv-overview" id="overview">
              <article class="tv-overview-card tv-overview-card--total">
                <span class="tv-overview-label">Total tasks</span>
                <strong class="tv-overview-value">{{ visibleTasks().length }}</strong>
                <p class="tv-overview-copy">All items currently visible in this workspace.</p>
              </article>

              <article class="tv-overview-card tv-overview-card--todo">
                <span class="tv-overview-label">To do</span>
                <strong class="tv-overview-value">{{ countByStatus(TaskStatus.Todo) }}</strong>
                <p class="tv-overview-copy">Tasks ready to be picked up by the team.</p>
              </article>

              <article class="tv-overview-card tv-overview-card--progress">
                <span class="tv-overview-label">In progress</span>
                <strong class="tv-overview-value">{{ countByStatus(TaskStatus.InProgress) }}</strong>
                <p class="tv-overview-copy">Tasks actively moving through delivery.</p>
              </article>

              <article class="tv-overview-card tv-overview-card--done">
                <span class="tv-overview-label">Completed</span>
                <strong class="tv-overview-value">{{ countByStatus(TaskStatus.Done) }}</strong>
                <p class="tv-overview-copy">Work items already resolved by the team.</p>
              </article>
            </div>

            <div class="tv-search-row" id="filters">
              <div style="position:relative;flex:1;">
                <svg style="position:absolute;left:11px;top:50%;transform:translateY(-50%);pointer-events:none;opacity:0.42;" width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                  <circle cx="6.5" cy="6.5" r="5" stroke="var(--tv-ink)" stroke-width="1.5"/>
                  <path d="M10.5 10.5L14 14" stroke="var(--tv-ink)" stroke-width="1.5" stroke-linecap="round"/>
                </svg>
                <input
                  class="tv-search tv-search--wide"
                  style="padding-left:34px;"
                  placeholder="Search tasks by title or description…"
                  [value]="filters().search"
                  (input)="patchFilter('search', readValue($event))"
                />
              </div>
            </div>

            <section class="tv-board-wrap tv-board-wrap--spaced" id="board">
                <div class="tv-board-toolbar" id="statuses">
                  <div>
                    <h2 class="tv-board-title">Board</h2>
                    <p class="tv-board-meta">Drag tasks between columns to update status and order.</p>
                  </div>
                  <div *ngIf="tasksLoading()" class="tv-board-syncing">
                    <span class="tv-board-syncing-dot"></span>
                    <span class="tv-board-syncing-dot"></span>
                    <span class="tv-board-syncing-dot"></span>
                    <span class="tv-board-syncing-label">Syncing…</span>
                  </div>
                </div>

                <div *ngIf="chatLoading() && !tasksLoading()" class="tv-board-ai-hint">
                  AI is working — board will refresh automatically when done.
                </div>

                <div *ngIf="taskActionError()" class="tv-audit-alert tv-audit-alert--error tv-board-alert">
                  {{ taskActionError() }}
                </div>

                <div class="tv-board" id="tasks">
                  <article
                    *ngFor="let column of boardColumns()"
                    class="tv-column"
                    [class.is-active]="dropStatus() === column.status && !dropBeforeTaskId()"
                    (dragover)="allowColumnDrop(column.status, $event)"
                    (drop)="dropOnColumn(column.status, $event)"
                  >
                    <header class="tv-column-header">
                      <div class="tv-column-title">
                        <span class="tv-column-dot" [class.todo]="column.tone === 'todo'" [class.progress]="column.tone === 'progress'" [class.done]="column.tone === 'done'"></span>
                        <span>{{ column.title }}</span>
                      </div>
                      <span class="tv-column-count">{{ column.tasks.length }}</span>
                    </header>

                    <div class="tv-column-body">
                      <div
                        class="tv-drop-zone"
                        [class.is-active]="dropStatus() === column.status && !dropBeforeTaskId()"
                        (dragover)="allowColumnDrop(column.status, $event)"
                        (drop)="dropOnColumn(column.status, $event)"
                      ></div>

                      <ng-container *ngFor="let task of column.tasks">
                        <div
                          class="tv-drop-zone"
                          [class.is-active]="dropStatus() === column.status && dropBeforeTaskId() === task.id"
                          (dragover)="allowCardDrop(column.status, task.id, $event)"
                          (drop)="dropBeforeTask(column.status, task.id, $event)"
                        ></div>

                        <article
                          class="tv-card-issue"
                          [attr.id]="taskCardId(task.id)"
                          [class.is-dragging]="draggingTaskId() === task.id"
                          [class.is-highlighted]="highlightedTaskId() === task.id"
                          [draggable]="true"
                          (dragstart)="startDrag(task)"
                          (dragend)="endDrag()"
                        >
                          <div class="tv-issue-top">
                            <div class="tv-issue-type">
                              <span class="tv-column-dot" [class.todo]="column.tone === 'todo'" [class.progress]="column.tone === 'progress'" [class.done]="column.tone === 'done'"></span>
                              <span>Task</span>
                            </div>
                            <span class="tv-issue-key">{{ issueKey(task) }}</span>
                          </div>

                          <h3 class="tv-issue-title">{{ task.title }}</h3>
                          <p class="tv-issue-copy">{{ task.description || 'No description provided.' }}</p>

                          <div *ngIf="task.assigneeName" class="tv-issue-assignee">
                            <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true" style="opacity:0.55;flex-shrink:0;"><circle cx="5.5" cy="3.5" r="2" stroke="currentColor" stroke-width="1.3"/><path d="M1.5 10c0-2.21 1.79-4 4-4s4 1.79 4 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
                            <span>{{ task.assigneeName }}</span>
                          </div>

                          <div class="tv-issue-bottom">
                            <div class="tv-card-tags">
                              <span class="tv-tag">{{ task.category }}</span>
                            </div>
                            <div class="tv-card-actions">
                              <ng-container *ngIf="canManageTask(task)">
                                <button
                                  class="tv-ghost-btn tv-card-action-btn"
                                  type="button"
                                  draggable="false"
                                  (mousedown)="suppressCardAction($event)"
                                  (click)="startEditTask(task, $event)"
                                >
                                  Edit
                                </button>
                                <button
                                  class="tv-ghost-btn tv-card-action-btn"
                                  type="button"
                                  draggable="false"
                                  (mousedown)="suppressCardAction($event)"
                                  (click)="deleteTask(task, $event)"
                                  [disabled]="deletingTaskId() === task.id"
                                >
                                  {{ deletingTaskId() === task.id ? 'Deleting...' : 'Delete' }}
                                </button>
                              </ng-container>
                              <button
                                *ngIf="editingTask()?.id === task.id"
                                class="tv-ghost-btn tv-card-action-btn"
                                type="button"
                                draggable="false"
                                (mousedown)="suppressCardAction($event)"
                                (click)="cancelEditTask($event)"
                              >
                                Editing
                              </button>
                              <button
                                *ngIf="!task.assigneeId"
                                class="tv-ghost-btn tv-card-action-btn tv-card-action-btn--assign"
                                type="button"
                                draggable="false"
                                (mousedown)="suppressCardAction($event)"
                                (click)="assignToMe(task, $event)"
                              >
                                Assign to me
                              </button>
                              <button
                                *ngIf="task.assigneeId === authService.user()?.id"
                                class="tv-ghost-btn tv-card-action-btn"
                                type="button"
                                draggable="false"
                                (mousedown)="suppressCardAction($event)"
                                (click)="unassignTask(task, $event)"
                              >
                                Unassign
                              </button>
                              <span class="tv-avatar" [title]="task.ownerName">{{ ownerInitials(task.ownerName) }}</span>
                            </div>
                          </div>
                        </article>
                      </ng-container>

                      <div *ngIf="!column.tasks.length" class="tv-empty-col">
                        <span class="tv-empty-col-icon">
                          {{ column.tone === 'todo' ? '📋' : column.tone === 'progress' ? '⚡' : '✓' }}
                        </span>
                        <p class="tv-empty-col-text">No tasks here yet.<br>Drag a card or create one.</p>
                      </div>
                    </div>
                  </article>
                </div>
              </section>

            <section *ngIf="canReadAuditLogs()" class="tv-panel tv-audit-panel" id="audit-log">
              <div class="tv-panel-header">
                <div>
                  <h2 class="tv-panel-title">Access logs</h2>
                  <p class="tv-panel-copy">
                    Review task activity across organizations you can administer.
                  </p>
                </div>
                <div class="tv-audit-actions">
                  <span class="tv-pill">{{ auditLogsTotal() || auditLogs().length }} entries</span>
                  <button class="tv-ghost-btn" type="button" (click)="loadAuditLogs()" [disabled]="auditLogsLoading()">
                    {{ auditLogsLoading() ? 'Refreshing...' : 'Refresh logs' }}
                  </button>
                </div>
              </div>

              <div class="tv-panel-body">
                <div *ngIf="auditLogsError()" class="tv-audit-alert tv-audit-alert--error">
                  {{ auditLogsError() }}
                </div>

                <div *ngIf="auditLogsLoading() && !auditLogs().length" class="tv-empty">
                  Loading audit log entries...
                </div>

                <div *ngIf="!auditLogsLoading() && !auditLogsError() && !auditLogs().length" class="tv-empty">
                  No audit log entries are available for your current organization scope.
                </div>

                <div *ngIf="auditLogs().length" class="tv-audit-filters">
                  <button class="tv-audit-filter-btn" type="button" [class.active]="auditLogFilter() === 'all'" (click)="setAuditLogFilter('all')">All</button>
                  <button class="tv-audit-filter-btn" type="button" [class.active]="auditLogFilter() === 'create'" (click)="setAuditLogFilter('create')">Create</button>
                  <button class="tv-audit-filter-btn" type="button" [class.active]="auditLogFilter() === 'update'" (click)="setAuditLogFilter('update')">Update</button>
                  <button class="tv-audit-filter-btn" type="button" [class.active]="auditLogFilter() === 'delete'" (click)="setAuditLogFilter('delete')">Delete</button>
                </div>

                <div *ngIf="visibleAuditLogs().length" class="tv-audit-list">
                  <article
                    *ngFor="let entry of visibleAuditLogs()"
                    class="tv-audit-item"
                    [class.tv-audit-item--create]="auditTone(entry.action) === 'create'"
                    [class.tv-audit-item--update]="auditTone(entry.action) === 'update'"
                    [class.tv-audit-item--delete]="auditTone(entry.action) === 'delete'"
                  >
                    <div class="tv-audit-item-top">
                      <div class="tv-audit-item-title">
                        <strong class="tv-audit-action">{{ presentAuditAction(entry.action) }}</strong>
                        <span class="tv-audit-separator">/</span>
                        <span class="tv-audit-actor">{{ entry.actorName }}</span>
                      </div>
                      <span class="tv-audit-time">{{ entry.createdAt | date: 'medium' }}</span>
                    </div>

                    <p class="tv-audit-message">{{ entry.message }}</p>

                    <div
                      *ngIf="entry.resourceSummary || entry.resourceDescription || entry.resourceCategory || entry.resourceStatus"
                      class="tv-audit-details"
                    >
                      <div *ngIf="entry.resourceSummary" class="tv-audit-detail-row">
                        <span class="tv-audit-detail-label">Summary</span>
                        <strong class="tv-audit-detail-value">{{ entry.resourceSummary }}</strong>
                      </div>
                      <div *ngIf="entry.resourceDescription" class="tv-audit-detail-row">
                        <span class="tv-audit-detail-label">Description</span>
                        <span class="tv-audit-detail-copy">{{ entry.resourceDescription }}</span>
                      </div>
                      <div *ngIf="entry.resourceCategory" class="tv-audit-detail-row">
                        <span class="tv-audit-detail-label">Category</span>
                        <span class="tv-audit-detail-value">{{ entry.resourceCategory }}</span>
                      </div>
                      <div *ngIf="entry.resourceStatus" class="tv-audit-detail-row">
                        <span class="tv-audit-detail-label">Status</span>
                        <span class="tv-audit-detail-value">{{ presentStatus(entry.resourceStatus) }}</span>
                      </div>
                    </div>

                    <div class="tv-audit-meta">
                      <span>Resource: {{ entry.resourceType }} / {{ entry.resourceId }}</span>
                    </div>
                  </article>
                </div>

                <div *ngIf="auditLogs().length && !visibleAuditLogs().length" class="tv-empty">
                  No logs match the selected filter on this page.
                </div>

                <div *ngIf="auditLogs().length && auditLogsTotalPages() > 1" class="tv-audit-footer">
                  <button
                    *ngFor="let page of auditLogPages()"
                    class="tv-audit-page-btn"
                    type="button"
                    [class.active]="page === auditLogsPage()"
                    (click)="goToAuditLogPage(page)"
                    [disabled]="auditLogsLoading() && page !== auditLogsPage()"
                  >
                    {{ page }}
                  </button>
                </div>
              </div>
            </section>

            <!-- ── Team & Organization hierarchy ───────────────────── -->
            <section class="tv-panel tv-team-panel" id="team">
              <div class="tv-panel-header">
                <div>
                  <h2 class="tv-panel-title">Team &amp; Organization</h2>
                  <p class="tv-panel-copy">
                    {{ canReadOrgChildren() ? 'Your organization and its sub-organizations with all members and their roles.' : 'Your organization and your membership details.' }}
                  </p>
                </div>
                <div class="tv-audit-actions">
                  <button
                    *ngIf="canManageUsers()"
                    class="tv-primary-btn"
                    type="button"
                    (click)="openUserModal()"
                  >
                    + Add user
                  </button>
                  <button class="tv-ghost-btn" type="button" (click)="loadOrgHierarchy()" [disabled]="orgLoading()">
                    {{ orgLoading() ? 'Loading…' : 'Refresh' }}
                  </button>
                </div>
              </div>

              <div class="tv-panel-body">
                <div *ngIf="orgError()" class="tv-audit-alert tv-audit-alert--error">
                  {{ orgError() }}
                </div>

                <div *ngIf="orgLoading() && !orgHierarchy().length" class="tv-empty">
                  Loading organization data…
                </div>

                <div *ngIf="!orgLoading() && !orgError() && !orgHierarchy().length" class="tv-empty">
                  No organization data available.
                </div>

                <div *ngIf="orgHierarchy().length" class="tv-org-tree">
                  <ng-container *ngFor="let node of orgHierarchy()">
                    <ng-container *ngTemplateOutlet="orgNode; context: { $implicit: node, depth: 0 }"></ng-container>
                  </ng-container>
                </div>
              </div>
            </section>

            <ng-template #orgNode let-node let-depth="depth">
              <div class="tv-org-node" [class.tv-org-node--child]="depth > 0" [style.margin-left.px]="depth * 24">
                <div class="tv-org-node-header">
                  <div class="tv-org-node-icon">
                    <svg *ngIf="!node.parentOrganizationId" width="16" height="16" viewBox="0 0 16 16" fill="none">
                      <rect x="1" y="6" width="14" height="9" rx="2" stroke="currentColor" stroke-width="1.4"/>
                      <path d="M5 6V4a3 3 0 0 1 6 0v2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                    </svg>
                    <svg *ngIf="node.parentOrganizationId" width="16" height="16" viewBox="0 0 16 16" fill="none">
                      <path d="M2 4h12v9a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4Z" stroke="currentColor" stroke-width="1.4"/>
                      <path d="M5 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                    </svg>
                  </div>
                  <div class="tv-org-node-meta">
                    <span class="tv-org-node-name">{{ node.name }}</span>
                    <span class="tv-org-node-badge" [class.tv-org-node-badge--root]="!node.parentOrganizationId" [class.tv-org-node-badge--child]="node.parentOrganizationId">
                      {{ node.parentOrganizationId ? 'Sub-org' : 'Root org' }}
                    </span>
                    <span *ngIf="node.isCurrentUserOrg" class="tv-org-node-badge tv-org-node-badge--you">Your org</span>
                  </div>
                  <span class="tv-org-member-count">{{ node.members.length }} {{ node.members.length === 1 ? 'member' : 'members' }}</span>
                </div>

                <div *ngIf="node.members.length" class="tv-org-members">
                  <div
                    *ngFor="let member of node.members"
                    class="tv-org-member"
                    [class.tv-org-member--you]="member.id === authService.user()?.id"
                  >
                    <div class="tv-org-member-avatar" [class.tv-org-member-avatar--owner]="member.role === 'OWNER'" [class.tv-org-member-avatar--admin]="member.role === 'ADMIN'">
                      {{ memberInitials(member) }}
                    </div>
                    <div class="tv-org-member-info">
                      <span class="tv-org-member-name">{{ member.firstName }} {{ member.lastName }}<span *ngIf="member.id === authService.user()?.id" class="tv-org-member-you-tag">You</span></span>
                      <span class="tv-org-member-email">{{ member.email }}</span>
                    </div>
                    <span class="tv-role-badge" [class.tv-role-badge--owner]="member.role === 'OWNER'" [class.tv-role-badge--admin]="member.role === 'ADMIN'" [class.tv-role-badge--viewer]="member.role === 'VIEWER'">
                      {{ member.role | titlecase }}
                    </span>
                  </div>
                </div>

                <div *ngIf="node.children.length" class="tv-org-children">
                  <div class="tv-org-connector">
                    <div class="tv-org-connector-line"></div>
                    <span class="tv-org-connector-label">Sub-organizations</span>
                  </div>
                  <ng-container *ngFor="let child of node.children">
                    <ng-container *ngTemplateOutlet="orgNode; context: { $implicit: child, depth: depth + 1 }"></ng-container>
                  </ng-container>
                </div>
              </div>
            </ng-template>
          </section>
        </div>

        <div *ngIf="taskModalOpen()" class="tv-modal-backdrop" (click)="closeTaskModal()">
          <div class="tv-modal" (click)="$event.stopPropagation()">
            <div class="tv-panel-header tv-modal-header">
              <div>
                <h2 class="tv-panel-title">{{ editingTask() ? 'Edit task' : 'Create task' }}</h2>
                <p class="tv-panel-copy">
                  {{ editingTask() ? 'Update the selected task and save your changes.' : 'Add a task directly into the active workflow board.' }}
                </p>
              </div>
              <button class="tv-modal-close" type="button" aria-label="Close task modal" (click)="closeTaskModal()">✕</button>
            </div>

            <div class="tv-panel-body">
              <form class="tv-form-stack" [formGroup]="taskForm" (ngSubmit)="submitTaskForm()">
                <div>
                  <label class="tv-label">Summary</label>
                  <input class="tv-input" placeholder="Task summary" formControlName="title" [disabled]="isTaskFormDisabled()" />
                </div>

                <div>
                  <label class="tv-label">Description</label>
                  <textarea class="tv-textarea" placeholder="Add details" formControlName="description" [disabled]="isTaskFormDisabled()"></textarea>
                </div>

                <div class="tv-form-grid">
                  <div>
                    <label class="tv-label">Category</label>
                    <input class="tv-input" placeholder="General" formControlName="category" [disabled]="isTaskFormDisabled()" />
                  </div>

                  <div>
                    <label class="tv-label">Status</label>
                    <select class="tv-select" formControlName="status" [disabled]="isTaskFormDisabled()">
                      <option *ngFor="let status of statuses" [value]="status">
                        {{ presentStatus(status) }}
                      </option>
                    </select>
                  </div>
                </div>

                <div>
                  <label class="tv-label">Assignee</label>
                  <select class="tv-select" formControlName="assigneeId">
                    <option [ngValue]="null">Unassigned</option>
                    <option *ngFor="let u of assignableUsers()" [ngValue]="u.id">
                      {{ u.firstName }} {{ u.lastName }} ({{ u.role | titlecase }})
                    </option>
                  </select>
                </div>

                <div
                  *ngIf="!canCreateTasks() && !editingTask()"
                  class="rounded-[10px] border border-[var(--tv-border)] bg-[var(--tv-surface-muted)] px-3 py-3 text-sm text-[var(--tv-copy)]"
                >
                  Your current role has read-only access. Use an account with create permissions to add tasks.
                </div>

                <div
                  *ngIf="createError()"
                  class="rounded-[10px] border border-[rgba(174,46,36,0.2)] bg-[rgba(255,243,241,0.9)] px-3 py-3 text-sm text-[#ae2e24]"
                >
                  {{ createError() }}
                </div>

                <div *ngIf="duplicateCandidates().length && pendingTaskDraft()" class="tv-duplicate-callout">
                  <div class="tv-duplicate-header">
                    <div>
                      <h3 class="tv-duplicate-title">Possible duplicates</h3>
                      <p class="tv-duplicate-copy">Merge into an existing task or create the draft anyway.</p>
                    </div>
                    <button class="tv-ghost-btn" type="button" (click)="createTaskAnyway()" [disabled]="creating()">
                      Create anyway
                    </button>
                  </div>

                  <div class="tv-duplicate-list">
                    <article *ngFor="let candidate of duplicateCandidates()" class="tv-duplicate-item">
                      <div class="tv-duplicate-item-top">
                        <strong>{{ candidate.title }}</strong>
                        <span class="tv-pill">{{ candidate.similarity | percent: '1.0-0' }} match</span>
                      </div>
                      <p class="tv-duplicate-item-copy">{{ candidate.description || 'No description provided.' }}</p>
                      <div class="tv-duplicate-item-meta">
                        <span>{{ presentStatus(candidate.status) }}</span>
                        <span>{{ candidate.category }}</span>
                        <span>{{ candidate.ownerName }}</span>
                      </div>
                      <div class="tv-duplicate-actions">
                        <button class="tv-primary-btn" type="button" (click)="mergeDuplicateCandidate(candidate)" [disabled]="creating()">
                          Merge
                        </button>
                        <button class="tv-ghost-btn" type="button" (click)="focusTask(candidate.taskId)">View task</button>
                      </div>
                    </article>
                  </div>
                </div>

                <div class="tv-form-actions">
                  <button
                    class="tv-primary-btn"
                    type="submit"
                    [disabled]="taskForm.invalid || creating() || updatingTask() || isTaskFormDisabled()"
                  >
                    {{
                      creating()
                        ? 'Creating...'
                        : updatingTask()
                          ? 'Saving...'
                          : editingTask()
                            ? 'Save changes'
                            : 'Create task'
                    }}
                  </button>
                  <button
                    class="tv-ghost-btn"
                    type="button"
                    (click)="closeTaskModal()"
                    [disabled]="creating() || updatingTask()"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>

        <div *ngIf="userModalOpen()" class="tv-modal-backdrop" (click)="closeUserModal()">
          <div class="tv-modal" (click)="$event.stopPropagation()">
            <div class="tv-panel-header tv-modal-header">
              <div>
                <h2 class="tv-panel-title">Add team member</h2>
                <p class="tv-panel-copy">Create a new user account in your organization.</p>
              </div>
              <button class="tv-modal-close" type="button" aria-label="Close" (click)="closeUserModal()">✕</button>
            </div>

            <div class="tv-panel-body">
              <form class="tv-form-stack" [formGroup]="userForm" (ngSubmit)="submitUserForm()">
                <div class="tv-form-grid">
                  <div>
                    <label class="tv-label">First name</label>
                    <input class="tv-input" placeholder="Jane" formControlName="firstName" />
                  </div>
                  <div>
                    <label class="tv-label">Last name</label>
                    <input class="tv-input" placeholder="Smith" formControlName="lastName" />
                  </div>
                </div>

                <div>
                  <label class="tv-label">Email</label>
                  <input class="tv-input" type="email" placeholder="jane@example.com" formControlName="email" />
                </div>

                <div>
                  <label class="tv-label">Password</label>
                  <input class="tv-input" type="password" placeholder="Min. 8 characters" formControlName="password" />
                </div>

                <div class="tv-form-grid">
                  <div>
                    <label class="tv-label">Role</label>
                    <select class="tv-select" formControlName="role">
                      <option [value]="'VIEWER'">Viewer</option>
                      <option [value]="'ADMIN'">Admin</option>
                      <option *ngIf="authService.user()?.role === 'OWNER'" [value]="'OWNER'">Owner</option>
                    </select>
                  </div>
                  <div>
                    <label class="tv-label">Organization</label>
                    <select class="tv-select" formControlName="organizationId">
                      <ng-container *ngFor="let node of orgHierarchy()">
                        <option [value]="node.id">{{ node.name }}</option>
                        <option *ngFor="let child of node.children" [value]="child.id">&#8627; {{ child.name }}</option>
                      </ng-container>
                    </select>
                  </div>
                </div>

                <div *ngIf="userCreateError()" class="rounded-[10px] border border-[rgba(174,46,36,0.2)] bg-[rgba(255,243,241,0.9)] px-3 py-3 text-sm text-[#ae2e24]">
                  {{ userCreateError() }}
                </div>

                <div class="tv-form-actions">
                  <button class="tv-primary-btn" type="submit" [disabled]="userForm.invalid || userCreating()">
                    {{ userCreating() ? 'Creating...' : 'Create user' }}
                  </button>
                  <button class="tv-ghost-btn" type="button" (click)="closeUserModal()" [disabled]="userCreating()">
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>

        <div *ngIf="chatPanelOpen()" class="tv-chat-shell">
          <button class="tv-chat-backdrop" type="button" aria-label="Close AI assistant" (click)="closeChatPanel()"></button>

          <aside class="tv-chat-panel">
            <div class="tv-chat-header">
              <div>
                <p class="tv-chat-kicker">AI-Powered Extensions</p>
                <h2 class="tv-panel-title">Task assistant</h2>
              </div>
              <button class="tv-modal-close" type="button" aria-label="Close AI assistant" (click)="closeChatPanel()">✕</button>
            </div>

            <div class="tv-chat-body">
              <div *ngIf="chatError()" class="tv-audit-alert tv-audit-alert--error">
                {{ chatError() }}
              </div>

              <div *ngIf="!chatMessages().length && !chatLoading()" class="tv-chat-empty">
                <div style="text-align:center;padding:8px 0 4px;">
                  <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true" style="opacity:0.38;">
                    <path d="M18 4L21.2 13.8L31 17L21.2 20.2L18 30L14.8 20.2L5 17L14.8 13.8L18 4Z" stroke="var(--tv-blue)" stroke-width="2" stroke-linejoin="round"/>
                  </svg>
                </div>
                <p class="tv-chat-empty-copy" style="text-align:center;">Ask questions, create tasks from natural language, or detect and merge duplicates.</p>
                <div class="tv-chat-suggestions">
                  <button *ngFor="let prompt of suggestedPrompts" class="tv-suggestion-chip" type="button" (click)="useSuggestedPrompt(prompt)">
                    {{ prompt }}
                  </button>
                </div>
              </div>

              <div class="tv-chat-thread">
                <article
                  *ngFor="let message of chatMessages()"
                  class="tv-chat-message"
                  [class.tv-chat-message--user]="message.role === 'user'"
                  [class.tv-chat-message--assistant]="message.role === 'assistant'"
                >
                  <div class="tv-chat-bubble">
                    <p class="tv-chat-copy">{{ message.content }}<span *ngIf="chatStreaming() && message.role === 'assistant' && message === chatMessages()[chatMessages().length - 1] && message.content" class="tv-chat-cursor">|</span></p>
                    <span class="tv-chat-time">{{ message.createdAt | date: 'shortTime' }}</span>
                  </div>

                  <div *ngIf="message.sources.length" class="tv-chat-sources">
                    <button
                      *ngFor="let source of message.sources"
                      class="tv-chat-source"
                      type="button"
                      (click)="focusTask(source.taskId)"
                    >
                      <strong>{{ source.title }}</strong>
                      <span>{{ presentStatus(source.status) }} · {{ source.similarity | number: '1.2-2' }}</span>
                    </button>
                  </div>

                  <div *ngIf="message.duplicateCandidates.length && message.draftTask" class="tv-duplicate-list">
                    <article *ngFor="let candidate of message.duplicateCandidates" class="tv-duplicate-item">
                      <div class="tv-duplicate-item-top">
                        <strong>{{ candidate.title }}</strong>
                        <span class="tv-pill">{{ candidate.similarity | percent: '1.0-0' }} match</span>
                      </div>
                      <p class="tv-duplicate-item-copy">{{ candidate.description || 'No description provided.' }}</p>
                      <div class="tv-duplicate-actions">
                        <ng-container *ngIf="!chatMessageActions().has(message.id); else dupActed">
                          <button class="tv-primary-btn" type="button" (click)="mergeChatDuplicate(message.id, message.draftTask!, candidate)">
                            Merge
                          </button>
                          <button class="tv-ghost-btn" type="button" (click)="createChatDraftAnyway(message.id, message.draftTask!)">
                            Create anyway
                          </button>
                        </ng-container>
                        <ng-template #dupActed>
                          <span class="tv-duplicate-action-done">
                            {{ chatMessageActions().get(message.id) === 'merged' ? '✓ Merged into existing task' : '✓ Created as new task' }}
                          </span>
                        </ng-template>
                      </div>
                    </article>
                  </div>

                  <div *ngIf="message.pendingAction" class="tv-chat-actions">
                    <button class="tv-primary-btn" type="button" (click)="confirmChatAction(message.pendingAction.id)">
                      Confirm delete
                    </button>
                  </div>
                </article>

                <div *ngIf="chatLoading() && !chatStreaming()" class="tv-chat-dots" aria-label="AI assistant is working">
                  <span></span><span></span><span></span>
                  <span class="tv-chat-dots-label">AI is thinking…</span>
                </div>
              </div>
            </div>

            <form class="tv-chat-composer" [class.tv-chat-composer--loading]="chatLoading()" (submit)="submitChatForm($event)">
              <textarea
                class="tv-chat-input"
                rows="3"
                [placeholder]="chatLoading() ? 'AI is responding…' : 'Ask about tasks, create work, or update status'"
                [value]="chatInput()"
                [disabled]="chatLoading()"
                (input)="updateChatInput($event)"
                (keydown)="handleChatComposerKeydown($event)"
              ></textarea>
              <div class="tv-chat-composer-actions">
                <span class="tv-chat-hint">{{ chatLoading() ? 'Please wait…' : 'Enter to send' }}</span>
                <button class="tv-primary-btn" type="submit" [disabled]="chatLoading() || !chatInput().trim()">
                  <span *ngIf="chatLoading()" class="tv-btn-spinner"></span>
                  {{ chatLoading() ? 'Responding…' : 'Send' }}
                </button>
              </div>
            </form>
          </aside>
        </div>

        <ng-template #loggedOut>
          <div class="flex items-center justify-center p-8">
            <div class="tv-panel max-w-md">
              <div class="tv-panel-body text-center">
                <h2 class="tv-panel-title">Session not active</h2>
                <p class="tv-panel-copy mt-2">
                  Return to login to continue into the task board.
                </p>
                <a routerLink="/login" class="tv-primary-btn mt-4 inline-flex">Back to login</a>
              </div>
            </div>
          </div>
        </ng-template>
      </div>
    </main>
  `,
})
export class DashboardPageComponent {
  private readonly auditLogPageSize = 20;
  protected readonly suggestedPrompts = [
    'What did I finish last week?',
    'Create a task to review the auth module tests.',
    'Summarize my team progress.',
  ];
  protected readonly authService = inject(AuthService);
  private readonly auditLogService = inject(AuditLogService);
  private readonly chatService = inject(ChatService);
  private readonly tasksService = inject(TasksService);
  private readonly organizationsService = inject(OrganizationsService);
  private readonly usersService = inject(UsersService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);

  protected readonly TaskStatus = TaskStatus;
  protected readonly statuses = [
    TaskStatus.Todo,
    TaskStatus.InProgress,
    TaskStatus.Done,
  ];
  protected readonly tasks = signal<TaskDto[]>([]);
  protected readonly creating = signal(false);
  protected readonly updatingTask = signal(false);
  protected readonly deletingTaskId = signal<string | null>(null);
  protected readonly editingTask = signal<TaskDto | null>(null);
  protected readonly taskModalOpen = signal(false);
  protected readonly createError = signal('');
  protected readonly duplicateCandidates = signal<DuplicateTaskCandidateDto[]>([]);
  protected readonly pendingTaskDraft = signal<DraftTaskDto | null>(null);
  protected readonly taskActionError = signal('');
  protected readonly tasksLoading = signal(false);
  protected readonly auditLogs = signal<AuditLogDto[]>([]);
  protected readonly auditLogFilter = signal<AuditLogFilter>('all');
  protected readonly auditLogsLoading = signal(false);
  protected readonly auditLogsError = signal('');
  protected readonly auditLogsPage = signal(1);
  protected readonly auditLogsTotalPages = signal(1);
  protected readonly auditLogsTotal = signal(0);
  private readonly auditLogsLegacyAll = signal<AuditLogDto[] | null>(null);
  protected readonly chatPanelOpen = signal(false);
  protected readonly chatMessages = signal<ChatMessageDto[]>([]);
  protected readonly chatLoading = signal(false);
  protected readonly chatStreaming = signal(false);
  protected readonly chatError = signal('');
  protected readonly chatInput = signal('');
  protected readonly chatMessageActions = signal(new Map<string, 'merged' | 'created'>());
  protected readonly highlightedTaskId = signal<string | null>(null);
  protected readonly draggingTaskId = signal<string | null>(null);
  protected readonly dropStatus = signal<TaskStatus | null>(null);
  protected readonly dropBeforeTaskId = signal<string | null>(null);
  protected readonly activeSection = signal('board');
  protected readonly filters = signal<TaskFilters>({
    status: '',
    search: '',
  });
  protected readonly orgHierarchy = signal<OrgHierarchyNodeDto[]>([]);
  protected readonly orgLoading = signal(false);
  protected readonly orgError = signal('');
  protected readonly users = signal<OrgMemberDto[]>([]);
  protected readonly usersLoading = signal(false);
  protected readonly userModalOpen = signal(false);
  protected readonly userCreating = signal(false);
  protected readonly userCreateError = signal('');

  protected readonly visibleTasks = computed(() =>
    this.tasksService.filter(this.tasks(), this.filters()),
  );
  protected readonly canCreateTasks = computed(() => this.authService.user()?.role !== Role.Viewer);
  protected readonly canManageUsers = computed(() => {
    const role = this.authService.user()?.role;
    return role === Role.Owner || role === Role.Admin;
  });
  protected readonly assignableUsers = computed(() => {
    const user = this.authService.user();
    if (!user) return [];
    if (user.role === Role.Viewer) {
      return this.users().filter((u) => u.id === user.id);
    }
    return this.users();
  });
  protected readonly canReadAuditLogs = computed(() => {
    const role = this.authService.user()?.role;
    return role === Role.Owner || role === Role.Admin;
  });
  protected readonly canReadOrgChildren = computed(() => {
    const role = this.authService.user()?.role;
    return role === Role.Owner || role === Role.Admin;
  });
  protected readonly visibleAuditLogs = computed(() => {
    const filter = this.auditLogFilter();
    if (filter === 'all') {
      return this.auditLogs();
    }

    return this.auditLogs().filter((entry) => this.auditTone(entry.action) === filter);
  });
  protected readonly auditLogPages = computed(() =>
    Array.from({ length: this.auditLogsTotalPages() }, (_, index) => index + 1),
  );

  protected readonly boardColumns = computed<BoardColumn[]>(() => {
    const tasks = this.visibleTasks();
    return [
      {
        status: TaskStatus.Todo,
        title: 'To Do',
        tone: 'todo',
        tasks: tasks.filter((task) => task.status === TaskStatus.Todo),
      },
      {
        status: TaskStatus.InProgress,
        title: 'In Progress',
        tone: 'progress',
        tasks: tasks.filter((task) => task.status === TaskStatus.InProgress),
      },
      {
        status: TaskStatus.Done,
        title: 'Done',
        tone: 'done',
        tasks: tasks.filter((task) => task.status === TaskStatus.Done),
      },
    ];
  });

  protected readonly taskForm = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(120)]],
    description: [''],
    category: ['General', [Validators.required, Validators.maxLength(60)]],
    status: [TaskStatus.Todo, [Validators.required]],
    assigneeId: this.fb.control<string | null>(null),
  });

  protected readonly userForm = this.fb.nonNullable.group({
    firstName: ['', [Validators.required, Validators.maxLength(60)]],
    lastName: ['', [Validators.required, Validators.maxLength(60)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(8)]],
    role: [Role.Viewer as Role, [Validators.required]],
    organizationId: ['', [Validators.required]],
  });

  constructor() {
    if (!this.authService.isAuthenticated()) {
      void this.router.navigateByUrl('/login');
      return;
    }

    this.loadTasks();
    this.loadUsers();
    if (this.canReadAuditLogs()) {
      this.loadAuditLogs();
    }
    this.loadOrgHierarchy();
  }

  presentStatus(status: TaskStatus): string {
    switch (status) {
      case TaskStatus.Backlog:
        return 'To Do';
      case TaskStatus.Todo:
        return 'To Do';
      case TaskStatus.InProgress:
        return 'In Progress';
      case TaskStatus.Done:
        return 'Done';
    }
  }

  userInitials(): string {
    const user = this.authService.user();
    if (!user) {
      return 'TV';
    }

    return `${user.firstName[0] ?? ''}${user.lastName[0] ?? ''}`.toUpperCase();
  }

  loadOrgHierarchy(): void {
    this.orgLoading.set(true);
    this.orgError.set('');
    this.organizationsService.hierarchy().subscribe({
      next: (nodes) => {
        this.orgHierarchy.set(nodes);
        this.orgLoading.set(false);
      },
      error: (error) => {
        this.orgLoading.set(false);
        if (error?.status === 0) {
          this.orgError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }
        if (error?.status === 401 || error?.status === 403) {
          this.orgError.set('Access denied. Try logging out and back in.');
          return;
        }
        if (error?.status === 404) {
          this.orgError.set('Organization endpoint not found. Restart the backend server.');
          return;
        }
        this.orgError.set(`Organization data could not be loaded (${error?.status ?? 'unknown error'}). Check the backend console.`);
      },
    });
  }

  memberInitials(member: OrgMemberDto): string {
    return `${member.firstName[0] ?? ''}${member.lastName[0] ?? ''}`.toUpperCase();
  }

  ownerInitials(ownerName: string): string {
    return ownerName
      .split(' ')
      .map((part) => part[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }

  issueKey(task: TaskDto): string {
    return `TASK-${task.id.slice(0, 4).toUpperCase()}`;
  }

  presentAuditAction(action: string): string {
    return action.replace('.', ' / ').toUpperCase();
  }

  auditTone(action: string): 'create' | 'update' | 'delete' {
    if (action.includes('delete')) {
      return 'delete';
    }

    if (action.includes('create')) {
      return 'create';
    }

    return 'update';
  }

  countByStatus(status: TaskStatus): number {
    return this.visibleTasks().filter((task) => this.normalizeStatus(task.status) === status).length;
  }

  loadTasks(): void {
    this.tasksLoading.set(true);
    this.tasksService.list().subscribe({
      next: (tasks) => {
        this.tasks.set(tasks.map((task) => this.normalizeTask(task)));
        this.taskActionError.set('');
        this.tasksLoading.set(false);
      },
      error: (error) => {
        this.tasksLoading.set(false);
        if (error?.status === 401) {
          this.authService.logout();
          return;
        }
        if (error?.status === 0) {
          this.taskActionError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }
        this.taskActionError.set('Tasks could not be loaded. Please refresh the page.');
      },
    });
  }

  loadAuditLogs(page = 1): void {
    if (!this.canReadAuditLogs()) {
      return;
    }

    this.auditLogsLoading.set(true);
    this.auditLogsError.set('');

    this.auditLogService.list(page, this.auditLogPageSize).subscribe({
      next: (response) => {
        if (Array.isArray(response)) {
          this.auditLogsLegacyAll.set(response);
          this.setLegacyAuditLogPage(page);
          this.auditLogsLoading.set(false);
          return;
        }

        this.auditLogsLegacyAll.set(null);
        const parsed = this.normalizeAuditLogResponse(response);
        this.auditLogs.set(parsed.items);
        this.auditLogsPage.set(parsed.page);
        this.auditLogsTotal.set(parsed.total);
        this.auditLogsTotalPages.set(parsed.totalPages);
        this.auditLogsLoading.set(false);
      },
      error: (error) => {
        this.auditLogsLoading.set(false);
        if (error?.status === 403) {
          this.auditLogsError.set('Your current role cannot view access logs.');
          return;
        }

        if (error?.status === 0) {
          this.auditLogsError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }

        this.auditLogsError.set('Audit logs could not be loaded. Try again.');
      },
    });
  }

  goToAuditLogPage(page: number): void {
    if (page < 1 || page > this.auditLogsTotalPages() || page === this.auditLogsPage()) {
      return;
    }

    this.loadAuditLogs(page);
  }

  setAuditLogFilter(filter: AuditLogFilter): void {
    this.auditLogFilter.set(filter);
  }

  loadChatHistory(): void {
    this.chatLoading.set(true);
    this.chatError.set('');
    this.chatService.history().subscribe({
      next: (response) => {
        this.chatMessages.set(response.items);
        this.chatLoading.set(false);
      },
      error: (error) => {
        this.chatLoading.set(false);
        if (error?.status === 0) {
          this.chatError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }

        this.chatError.set('Chat history could not be loaded. Try again.');
      },
    });
  }

  submitTaskForm(): void {
    if (this.editingTask()) {
      this.updateTask();
      return;
    }

    this.createTask();
  }

  createTask(): void {
    if (this.taskForm.invalid || this.creating() || !this.canCreateTasks()) {
      return;
    }

    this.creating.set(true);
    this.createError.set('');
    this.duplicateCandidates.set([]);
    this.pendingTaskDraft.set(this.taskForm.getRawValue());
    this.taskActionError.set('');
    this.tasksService.create(this.taskForm.getRawValue()).subscribe({
      next: (task) => {
        this.tasks.set([...this.tasks(), this.normalizeTask(task)]);
        this.creating.set(false);
        this.closeTaskModal();
        if (this.canReadAuditLogs()) {
          this.loadAuditLogs();
        }
      },
      error: (error) => {
        this.creating.set(false);
        const duplicateCandidates = this.readDuplicateCandidates(error);
        if (error?.status === 409 && duplicateCandidates.length) {
          this.duplicateCandidates.set(duplicateCandidates);
          this.pendingTaskDraft.set(this.taskForm.getRawValue());
          this.createError.set('Potential duplicates found. Merge an existing task or create this draft anyway.');
          return;
        }

        if (error?.status === 403) {
          this.createError.set('Your current role does not have permission to create tasks.');
          return;
        }

        if (error?.status === 0) {
          this.createError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }

        this.createError.set('Task creation failed. Check the backend and try again.');
      },
    });
  }

  updateTask(): void {
    const task = this.editingTask();
    if (!task || this.taskForm.invalid || this.updatingTask()) {
      return;
    }

    this.updatingTask.set(true);
    this.createError.set('');
    this.duplicateCandidates.set([]);
    this.pendingTaskDraft.set(null);
    this.taskActionError.set('');
    this.tasksService.update(task.id, this.taskForm.getRawValue()).subscribe({
      next: (updatedTask) => {
        this.tasks.set(
          this.tasks().map((item) => (item.id === updatedTask.id ? this.normalizeTask(updatedTask) : item)),
        );
        this.updatingTask.set(false);
        this.closeTaskModal();
        if (this.canReadAuditLogs()) {
          this.loadAuditLogs();
        }
      },
      error: (error) => {
        this.updatingTask.set(false);
        if (error?.status === 403) {
          this.createError.set('You do not have permission to edit this task.');
          return;
        }

        if (error?.status === 0) {
          this.createError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }

        this.createError.set('Task update failed. Check the backend and try again.');
      },
    });
  }

  startEditTask(task: TaskDto, event?: Event): void {
    event?.stopPropagation();
    if (!this.canManageTask(task)) {
      this.taskActionError.set('You do not have permission to edit this task.');
      return;
    }

    this.editingTask.set(task);
    this.createError.set('');
    this.taskActionError.set('');
    this.taskForm.reset({
      title: task.title,
      description: task.description ?? '',
      category: task.category,
      status: this.normalizeStatus(task.status),
      assigneeId: task.assigneeId ?? null,
    });
    this.taskModalOpen.set(true);
  }

  cancelEditTask(event?: Event): void {
    event?.stopPropagation();
    this.closeTaskModal();
  }

  startDrag(task: TaskDto): void {
    this.draggingTaskId.set(task.id);
  }

  endDrag(): void {
    this.draggingTaskId.set(null);
    this.dropStatus.set(null);
    this.dropBeforeTaskId.set(null);
  }

  allowColumnDrop(status: TaskStatus, event: DragEvent): void {
    event.preventDefault();
    this.dropStatus.set(status);
    this.dropBeforeTaskId.set(null);
  }

  allowCardDrop(status: TaskStatus, taskId: string, event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.dropStatus.set(status);
    this.dropBeforeTaskId.set(taskId);
  }

  dropOnColumn(status: TaskStatus, event: DragEvent): void {
    event.preventDefault();
    this.reorderDraggedTask(status);
  }

  dropBeforeTask(status: TaskStatus, taskId: string, event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.reorderDraggedTask(status, taskId);
  }

  deleteTask(task: TaskDto, event?: Event): void {
    event?.stopPropagation();
    if (!this.canManageTask(task)) {
      this.taskActionError.set('You do not have permission to delete this task.');
      return;
    }

    this.deletingTaskId.set(task.id);
    this.taskActionError.set('');
    this.tasksService.remove(task.id).subscribe({
      next: () => {
        this.tasks.set(this.tasks().filter((item) => item.id !== task.id));
        this.deletingTaskId.set(null);
        if (this.editingTask()?.id === task.id) {
          this.resetTaskForm();
        }
        if (this.canReadAuditLogs()) {
          this.loadAuditLogs();
        }
      },
      error: (error) => {
        this.deletingTaskId.set(null);
        if (error?.status === 403) {
          this.taskActionError.set('You do not have permission to delete this task.');
          return;
        }

        if (error?.status === 0) {
          this.taskActionError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }

        this.taskActionError.set('Task deletion failed. Try again.');
      },
    });
  }

  patchFilter<Key extends keyof TaskFilters>(key: Key, value: TaskFilters[Key]): void {
    this.filters.set({
      ...this.filters(),
      [key]: value,
    });
  }

  readValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  scrollToSection(sectionId: string): void {
    const element = document.getElementById(sectionId);
    if (!element) {
      return;
    }

    this.activeSection.set(sectionId);
    const topOffset = 72;
    const top = element.getBoundingClientRect().top + window.scrollY - topOffset;
    window.scrollTo({
      top,
      behavior: 'smooth',
    });
  }

  canManageTask(task: TaskDto): boolean {
    const user = this.authService.user();
    if (!user) {
      return false;
    }

    return user.role === Role.Owner || user.role === Role.Admin || task.ownerId === user.id;
  }

  isTaskFormDisabled(): boolean {
    return !this.editingTask() && !this.canCreateTasks();
  }

  suppressCardAction(event: Event): void {
    event.stopPropagation();
  }

  openCreateModal(): void {
    this.resetTaskForm();
    this.taskModalOpen.set(true);
  }

  openChatPanel(): void {
    this.chatPanelOpen.set(true);
    if (!this.chatMessages().length) {
      this.loadChatHistory();
    }
  }

  closeChatPanel(): void {
    this.chatPanelOpen.set(false);
    this.chatError.set('');
  }

  updateChatInput(event: Event): void {
    this.chatInput.set((event.target as HTMLTextAreaElement).value);
  }

  handleChatComposerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.sendChatMessage();
    }
  }

  submitChatForm(event: SubmitEvent): void {
    event.preventDefault();
    this.sendChatMessage();
  }

  useSuggestedPrompt(prompt: string): void {
    this.chatInput.set(prompt);
    this.sendChatMessage();
  }

  sendChatMessage(): void {
    const message = this.chatInput().trim();
    if (!message || this.chatLoading()) {
      return;
    }

    const streamingId = `streaming-${Date.now()}`;

    this.chatMessages.set([
      ...this.chatMessages(),
      {
        id: `local-user-${Date.now()}`,
        role: 'user',
        content: message,
        intent: null,
        sources: [],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: streamingId,
        role: 'assistant',
        content: '',
        intent: null,
        sources: [],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: false,
        createdAt: new Date().toISOString(),
      },
    ]);
    this.chatInput.set('');
    this.chatLoading.set(true);
    this.chatStreaming.set(true);
    this.chatError.set('');

    this.chatService.askStream(message).subscribe({
      next: (event: ChatStreamEvent) => {
        if (event.type === 'delta') {
          this.chatMessages.update((msgs) =>
            msgs.map((m) =>
              m.id === streamingId ? { ...m, content: m.content + event.text } : m,
            ),
          );
        } else if (event.type === 'done') {
          this.chatStreaming.set(false);
          this.chatMessages.update((msgs) =>
            msgs.map((m) => (m.id === streamingId ? event.message : m)),
          );
          this.chatLoading.set(false);
          this.handleAssistantMutation(event.message);
        }
      },
      error: (error: unknown) => {
        this.chatLoading.set(false);
        this.chatStreaming.set(false);
        this.chatMessages.update((msgs) => msgs.filter((m) => m.id !== streamingId));
        const httpError = error as { status?: number };
        if (httpError?.status === 0 || (error instanceof TypeError && (error as TypeError).message.includes('fetch'))) {
          this.chatError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }

        this.chatError.set('The AI assistant could not respond. Try again.');
      },
      complete: () => {
        this.chatLoading.set(false);
        this.chatStreaming.set(false);
      },
    });
  }

  confirmChatAction(actionId: string): void {
    this.chatMessages.set([
      ...this.chatMessages(),
      {
        id: `local-user-confirm-${Date.now()}`,
        role: 'user',
        content: 'Confirm delete',
        intent: null,
        sources: [],
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: false,
        createdAt: new Date().toISOString(),
      },
    ]);
    this.chatLoading.set(true);
    this.chatError.set('');
    this.chatService.confirm(actionId).subscribe({
      next: (response) => {
        this.chatMessages.set([...this.chatMessages(), response]);
        this.chatLoading.set(false);
        this.handleAssistantMutation(response);
      },
      error: (error) => {
        this.chatLoading.set(false);
        if (error?.status === 0) {
          this.chatError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }

        this.chatError.set('The confirmation request failed. Try again.');
      },
    });
  }

  createChatDraftAnyway(messageId: string, draft: DraftTaskDto): void {
    this.chatMessageActions.update((map) => new Map(map).set(messageId, 'created'));
    this.chatLoading.set(true);
    this.chatError.set('');
    this.tasksService.create(draft, { skipDuplicateCheck: true }).subscribe({
      next: (task) => {
        this.chatLoading.set(false);
        this.tasks.set([...this.tasks(), this.normalizeTask(task)]);
        this.pushLocalAssistantMessage(`I created ${task.title} after skipping duplicate checks.`, [task]);
      },
      error: (error) => {
        this.chatLoading.set(false);
        this.chatError.set(error?.status === 0 ? 'Cannot reach the API. Make sure the backend is running.' : 'The task could not be created from chat.');
      },
    });
  }

  mergeChatDuplicate(messageId: string, draft: DraftTaskDto, candidate: DuplicateTaskCandidateDto): void {
    this.chatMessageActions.update((map) => new Map(map).set(messageId, 'merged'));
    this.chatLoading.set(true);
    this.chatError.set('');
    this.tasksService.mergeDuplicate({
      targetTaskId: candidate.taskId,
      title: draft.title,
      description: draft.description,
      category: draft.category,
    }).subscribe({
      next: (task) => {
        this.chatLoading.set(false);
        this.tasks.set(this.tasks().map((item) => (item.id === task.id ? this.normalizeTask(task) : item)));
        this.pushLocalAssistantMessage(`I merged the draft into ${task.title}.`, [task]);
      },
      error: (error) => {
        this.chatLoading.set(false);
        this.chatError.set(error?.status === 0 ? 'Cannot reach the API. Make sure the backend is running.' : 'The duplicate merge failed.');
      },
    });
  }

  closeTaskModal(): void {
    this.taskModalOpen.set(false);
    this.resetTaskForm();
  }

  createTaskAnyway(): void {
    const draft = this.pendingTaskDraft();
    if (!draft || this.creating()) {
      return;
    }

    this.creating.set(true);
    this.createError.set('');
    this.tasksService.create(draft, { skipDuplicateCheck: true }).subscribe({
      next: (task) => {
        this.tasks.set([...this.tasks(), this.normalizeTask(task)]);
        this.creating.set(false);
        this.closeTaskModal();
        if (this.canReadAuditLogs()) {
          this.loadAuditLogs();
        }
      },
      error: (error) => {
        this.creating.set(false);
        this.createError.set(error?.status === 0 ? 'Cannot reach the API. Make sure the backend is running.' : 'Task creation failed. Check the backend and try again.');
      },
    });
  }

  mergeDuplicateCandidate(candidate: DuplicateTaskCandidateDto): void {
    const draft = this.pendingTaskDraft();
    if (!draft || this.creating()) {
      return;
    }

    this.creating.set(true);
    this.createError.set('');
    this.tasksService.mergeDuplicate({
      targetTaskId: candidate.taskId,
      title: draft.title,
      description: draft.description,
      category: draft.category,
    }).subscribe({
      next: (task) => {
        this.tasks.set(this.tasks().map((item) => (item.id === task.id ? this.normalizeTask(task) : item)));
        this.creating.set(false);
        this.closeTaskModal();
        if (this.canReadAuditLogs()) {
          this.loadAuditLogs();
        }
      },
      error: (error) => {
        this.creating.set(false);
        this.createError.set(error?.status === 0 ? 'Cannot reach the API. Make sure the backend is running.' : 'The duplicate merge failed. Try again.');
      },
    });
  }

  focusTask(taskId: string): void {
    this.closeChatPanel();
    this.closeTaskModal();
    this.highlightedTaskId.set(taskId);
    this.scrollToSection('board');
    window.setTimeout(() => {
      document.getElementById(this.taskCardId(taskId))?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 120);
    window.setTimeout(() => this.highlightedTaskId.set(null), 2400);
  }

  taskCardId(taskId: string): string {
    return `task-card-${taskId}`;
  }

  loadUsers(): void {
    this.usersLoading.set(true);
    this.usersService.list().subscribe({
      next: (users) => {
        this.users.set(users);
        this.usersLoading.set(false);
      },
      error: () => {
        this.usersLoading.set(false);
      },
    });
  }

  openUserModal(): void {
    const user = this.authService.user();
    const firstOrgId = this.orgHierarchy()[0]?.id ?? user?.organizationId ?? '';
    this.userForm.reset({
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      role: Role.Viewer,
      organizationId: user?.organizationId ?? firstOrgId,
    });
    this.userCreateError.set('');
    this.userModalOpen.set(true);
  }

  closeUserModal(): void {
    this.userModalOpen.set(false);
    this.userCreateError.set('');
  }

  submitUserForm(): void {
    if (this.userForm.invalid || this.userCreating()) {
      return;
    }

    this.userCreating.set(true);
    this.userCreateError.set('');
    this.usersService.create(this.userForm.getRawValue()).subscribe({
      next: (newUser) => {
        this.users.set([...this.users(), newUser]);
        this.userCreating.set(false);
        this.closeUserModal();
        this.loadOrgHierarchy();
      },
      error: (error) => {
        this.userCreating.set(false);
        if (error?.status === 409) {
          this.userCreateError.set('A user with this email already exists.');
          return;
        }
        if (error?.status === 403) {
          this.userCreateError.set('You do not have permission to create users with this role.');
          return;
        }
        if (error?.status === 0) {
          this.userCreateError.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }
        this.userCreateError.set('User creation failed. Try again.');
      },
    });
  }

  assignToMe(task: TaskDto, event: Event): void {
    event.stopPropagation();
    const user = this.authService.user();
    if (!user) {
      return;
    }

    this.tasksService.update(task.id, { assigneeId: user.id }).subscribe({
      next: (updated) => {
        this.tasks.set(this.tasks().map((t) => (t.id === updated.id ? this.normalizeTask(updated) : t)));
      },
      error: () => {
        this.taskActionError.set('Could not assign task. Try again.');
      },
    });
  }

  unassignTask(task: TaskDto, event: Event): void {
    event.stopPropagation();
    this.tasksService.update(task.id, { assigneeId: null }).subscribe({
      next: (updated) => {
        this.tasks.set(this.tasks().map((t) => (t.id === updated.id ? this.normalizeTask(updated) : t)));
      },
      error: () => {
        this.taskActionError.set('Could not unassign task. Try again.');
      },
    });
  }

  private reorderDraggedTask(targetStatus: TaskStatus, beforeTaskId?: string): void {
    const draggedTaskId = this.draggingTaskId();
    if (!draggedTaskId) {
      return;
    }

    const currentTasks = this.tasks().map((task) => ({ ...this.normalizeTask(task) }));
    const draggedTask = currentTasks.find((task) => task.id === draggedTaskId);
    if (!draggedTask) {
      this.endDrag();
      return;
    }

    const sortedWithoutDragged = (status: TaskStatus) =>
      currentTasks
        .filter((task) => this.normalizeStatus(task.status) === status && task.id !== draggedTaskId)
        .sort((left, right) => left.sortOrder - right.sortOrder);

    const columns = new Map<TaskStatus, TaskDto[]>(
      this.statuses.map((status) => [status, sortedWithoutDragged(status)]),
    );
    const targetTasks = [...(columns.get(targetStatus) ?? [])];
    const insertIndex =
      beforeTaskId === undefined ? targetTasks.length : targetTasks.findIndex((task) => task.id === beforeTaskId);

    targetTasks.splice(insertIndex < 0 ? targetTasks.length : insertIndex, 0, {
      ...draggedTask,
      status: targetStatus,
    });
    columns.set(targetStatus, targetTasks);

    const nextById = new Map<string, TaskDto>();
    this.statuses.forEach((status) => {
      (columns.get(status) ?? []).forEach((task, index) => {
        nextById.set(task.id, {
          ...task,
          status,
          sortOrder: index,
        });
      });
    });

    const nextTasks = currentTasks.map((task) => nextById.get(task.id) ?? task);
    const changedTasks = nextTasks.filter((nextTask) => {
      const previousTask = currentTasks.find((task) => task.id === nextTask.id);
      return (
        previousTask !== undefined &&
        (this.normalizeStatus(previousTask.status) !== nextTask.status || previousTask.sortOrder !== nextTask.sortOrder)
      );
    });

    this.tasks.set(nextTasks);
    this.endDrag();

    if (!changedTasks.length) {
      return;
    }

    forkJoin(
      changedTasks.map((task) =>
        this.tasksService.update(task.id, {
          status: task.status,
          sortOrder: task.sortOrder,
        }),
      ),
    ).subscribe({
      next: (updatedTasks) => {
        const updatedMap = new Map(updatedTasks.map((task) => [task.id, this.normalizeTask(task)]));
        this.tasks.set(this.tasks().map((task) => updatedMap.get(task.id) ?? task));
        if (this.canReadAuditLogs()) {
          this.loadAuditLogs();
        }
      },
      error: () => {
        this.loadTasks();
      },
    });
  }

  private resetTaskForm(): void {
    this.editingTask.set(null);
    this.createError.set('');
    this.duplicateCandidates.set([]);
    this.pendingTaskDraft.set(null);
    this.taskForm.reset({
      title: '',
      description: '',
      category: 'General',
      status: TaskStatus.Todo,
      assigneeId: null,
    });
  }

  private handleAssistantMutation(message: ChatMessageDto): void {
    if (!message.refreshedTasks) {
      return;
    }

    this.loadTasks();
    if (this.canReadAuditLogs()) {
      this.loadAuditLogs();
    }
  }

  private pushLocalAssistantMessage(content: string, tasks: TaskDto[]): void {
    const now = new Date().toISOString();
    this.chatMessages.set([
      ...this.chatMessages(),
      {
        id: `local-${now}`,
        role: 'assistant',
        content,
        intent: null,
        sources: tasks.map((task) => ({
          taskId: task.id,
          title: task.title,
          similarity: 1,
          status: task.status,
          ownerName: task.ownerName,
        })),
        duplicateCandidates: [],
        draftTask: null,
        pendingAction: null,
        refreshedTasks: true,
        createdAt: now,
      },
    ]);
    this.handleAssistantMutation({
      id: `local-${now}`,
      role: 'assistant',
      content,
      intent: null,
      sources: [],
      duplicateCandidates: [],
      draftTask: null,
      pendingAction: null,
      refreshedTasks: true,
      createdAt: now,
    });
  }

  private normalizeStatus(status: TaskStatus): TaskStatus {
    return status === TaskStatus.Backlog ? TaskStatus.Todo : status;
  }

  private readDuplicateCandidates(error: unknown): DuplicateTaskCandidateDto[] {
    const response = (error as { error?: unknown } | null)?.error;
    if (!response || typeof response !== 'object') {
      return [];
    }

    const candidates = (response as { candidates?: unknown }).candidates;
    return Array.isArray(candidates) ? (candidates as DuplicateTaskCandidateDto[]) : [];
  }

  private normalizeTask(task: TaskDto): TaskDto {
    return {
      ...task,
      status: this.normalizeStatus(task.status),
    };
  }

  private normalizeAuditLogResponse(
    response: AuditLogListResponseDto | AuditLogDto[],
  ): AuditLogListResponseDto {
    if (Array.isArray(response)) {
      return {
        items: response,
        page: 1,
        pageSize: response.length,
        total: response.length,
        totalPages: 1,
      };
    }

    return {
      items: response.items ?? [],
      page: response.page ?? 1,
      pageSize: response.pageSize ?? this.auditLogPageSize,
      total: response.total ?? response.items.length,
      totalPages: response.totalPages ?? 1,
    };
  }

  private setLegacyAuditLogPage(page: number): void {
    const all = this.auditLogsLegacyAll();
    if (!all) {
      return;
    }

    const currentPage = Math.max(page, 1);
    const start = (currentPage - 1) * this.auditLogPageSize;
    const end = start + this.auditLogPageSize;
    this.auditLogs.set(all.slice(start, end));
    this.auditLogsPage.set(currentPage);
    this.auditLogsTotal.set(all.length);
    this.auditLogsTotalPages.set(Math.max(1, Math.ceil(all.length / this.auditLogPageSize)));
  }
}
