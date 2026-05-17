import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'tv-login-page',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  template: `
    <main class="tv-app">
      <header class="tv-topbar">
        <div class="tv-topbar-left">
          <span class="tv-product-badge">T</span>
          <span class="tv-topbar-label">TurboVets Tasks</span>
        </div>
        <div class="tv-topbar-right">
          <button class="tv-topbar-btn" type="button">?</button>
        </div>
      </header>

      <section class="mx-auto grid min-h-[calc(100vh-56px)] max-w-6xl items-center gap-8 px-6 py-10 lg:grid-cols-[1.05fr_0.95fr]">
        <div>
          <p class="text-sm font-semibold uppercase tracking-[0.08em] text-[var(--tv-blue)]">
            TurboVets mission board
          </p>
          <h1 class="mt-4 text-5xl font-semibold tracking-[-0.03em] text-[var(--tv-ink)] sm:text-6xl">
            Plan work in a simple shared board.
          </h1>
          <p class="mt-5 max-w-2xl text-lg leading-8 text-[var(--tv-copy)]">
            This workspace is designed for different organizations and users who need a clear,
            compact workflow board with shared structure and controlled access.
          </p>

          <div class="mt-8 grid gap-4 sm:grid-cols-3">
            <article class="tv-panel p-5" style="border-top: 3px solid #6366f1;">
              <span class="tv-stat-icon">🔐</span>
              <p class="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--tv-copy-soft)]">
                Roles &amp; RBAC
              </p>
              <p class="mt-3 text-3xl font-semibold tracking-[-0.02em]" style="color:#6366f1;">3</p>
              <p class="mt-2 text-sm text-[var(--tv-copy)]">Owner, Admin, and Viewer access levels</p>
            </article>

            <article class="tv-panel p-5" style="border-top: 3px solid var(--tv-blue);">
              <span class="tv-stat-icon">⚡</span>
              <p class="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--tv-copy-soft)]">
                Workflow
              </p>
              <p class="mt-3 text-3xl font-semibold tracking-[-0.02em]" style="color:var(--tv-blue);">4</p>
              <p class="mt-2 text-sm text-[var(--tv-copy)]">Backlog, To Do, In Progress, Done</p>
            </article>

            <article class="tv-panel p-5" style="border-top: 3px solid var(--tv-success);">
              <span class="tv-stat-icon">✦</span>
              <p class="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--tv-copy-soft)]">
                AI-Powered
              </p>
              <p class="mt-3 text-3xl font-semibold tracking-[-0.02em]" style="color:var(--tv-success);">Smart</p>
              <p class="mt-2 text-sm text-[var(--tv-copy)]">Chat assistant, semantic search &amp; dedup</p>
            </article>
          </div>
        </div>

        <section class="tv-panel rounded-[20px]" style="border-top: 3px solid var(--tv-blue);">
          <div class="tv-panel-header">
            <div>
              <h2 class="tv-panel-title">Log in to continue</h2>
              <p class="tv-panel-copy">
                Use a seeded account to open the task board.
              </p>
            </div>
            <div style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;background:var(--tv-blue-soft);border:1px solid rgba(12,102,228,0.16);">
              <span style="width:7px;height:7px;border-radius:999px;background:#4ade80;flex-shrink:0;"></span>
              <span style="font-size:0.72rem;font-weight:700;color:var(--tv-blue-deep);">Live</span>
            </div>
          </div>

          <div class="tv-panel-body">
            <form class="tv-form-stack" [formGroup]="form" (ngSubmit)="submit()">
              <div>
                <label class="tv-label">Email</label>
                <input class="tv-input" type="email" placeholder="you@example.com" formControlName="email" />
              </div>

              <div>
                <label class="tv-label">Password</label>
                <input class="tv-input" type="password" placeholder="••••••••" formControlName="password" />
              </div>

              <div
                *ngIf="error()"
                class="rounded-[10px] border border-[rgba(174,46,36,0.2)] bg-[rgba(255,243,241,0.9)] px-3 py-3 text-sm text-[#ae2e24]"
              >
                {{ error() }}
              </div>

              <button
                class="tv-primary-btn mt-2"
                type="submit"
                style="width:100%;justify-content:center;display:flex;align-items:center;gap:8px;padding:11px 14px;"
                [disabled]="form.invalid || loading()"
              >
                <svg *ngIf="!loading()" width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M7 1a6 6 0 1 1 0 12A6 6 0 0 1 7 1Zm0 3v3l2 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                {{ loading() ? 'Logging in…' : 'Log in' }}
              </button>
            </form>

            <div class="mt-6 rounded-[12px] border border-[var(--tv-border)] bg-[var(--tv-surface-muted)] p-4">
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
                <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" style="opacity:0.5;flex-shrink:0;">
                  <rect x="1" y="5" width="10" height="6" rx="1.5" stroke="var(--tv-ink)" stroke-width="1.3"/>
                  <path d="M3.5 5V3.5a2.5 2.5 0 0 1 5 0V5" stroke="var(--tv-ink)" stroke-width="1.3" stroke-linecap="round"/>
                </svg>
                <p class="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--tv-copy-soft)]">
                  Seeded accounts
                </p>
              </div>
              <div style="display:grid;gap:4px;">
                <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;background:white;border-radius:8px;border:1px solid var(--tv-border);">
                  <span style="font-size:0.84rem;color:var(--tv-copy);">owner&#64;turbovets.test</span>
                  <span style="font-size:0.72rem;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(94,77,178,0.1);color:var(--tv-done);">Owner</span>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;background:white;border-radius:8px;border:1px solid var(--tv-border);">
                  <span style="font-size:0.84rem;color:var(--tv-copy);">admin&#64;turbovets.test</span>
                  <span style="font-size:0.72rem;font-weight:700;padding:2px 8px;border-radius:999px;background:var(--tv-blue-soft);color:var(--tv-blue-deep);">Admin</span>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 8px;background:white;border-radius:8px;border:1px solid var(--tv-border);">
                  <span style="font-size:0.84rem;color:var(--tv-copy);">viewer&#64;turbovets.test</span>
                  <span style="font-size:0.72rem;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(202,122,0,0.1);color:var(--tv-warning);">Viewer</span>
                </div>
              </div>
              <p style="margin-top:10px;font-size:0.82rem;color:var(--tv-copy-soft);">
                Password: <strong style="color:var(--tv-ink);font-family:monospace;">Password123!</strong>
              </p>
            </div>
          </div>
        </section>
      </section>
    </main>
  `,
})
export class LoginPageComponent {
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);

  readonly loading = signal(false);
  readonly error = signal('');
  readonly form = this.fb.nonNullable.group({
    email: ['admin@turbovets.test', [Validators.required, Validators.email]],
    password: ['Password123!', [Validators.required, Validators.minLength(8)]],
  });

  submit(): void {
    if (this.form.invalid || this.loading()) {
      return;
    }

    this.loading.set(true);
    this.error.set('');

    this.authService.login(this.form.getRawValue().email, this.form.getRawValue().password).subscribe({
      next: () => this.loading.set(false),
      error: (error: HttpErrorResponse) => {
        this.loading.set(false);
        if (error.status === 401) {
          this.error.set('Invalid email or password.');
          return;
        }

        if (error.status === 0) {
          this.error.set('Cannot reach the API. Make sure the backend is running.');
          return;
        }

        this.error.set('Login failed due to a server error. Check the backend terminal.');
      },
    });
  }
}
