import { CommonModule } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { SettingsService } from '../core/settings.service';

@Component({
  selector: 'tv-settings-page',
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
          <a class="tv-ghost-btn" routerLink="/">Back to board</a>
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
                  <h2 class="tv-sidebar-heading">System settings</h2>
                </div>
              </div>

              <div class="tv-sidebar-card">
                <p class="tv-sidebar-card-label">AI configuration</p>
                <strong class="tv-sidebar-card-value">{{ hasSavedOpenAiApiKey() ? 'Custom browser key saved' : 'Using backend default' }}</strong>
                <p class="tv-sidebar-card-copy">
                  This page controls the OpenAI key attached from this browser during AI task requests.
                </p>
              </div>

              <div class="tv-sidebar-group">
                <p class="tv-sidebar-title">Browse</p>
                <a class="tv-sidebar-link" routerLink="/">Board</a>
                <a class="tv-sidebar-link active" routerLink="/settings" routerLinkActive="active">Settings</a>
                <button class="tv-sidebar-link tv-sidebar-link--danger" type="button" (click)="authService.logout()">Log out</button>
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
            <p class="tv-breadcrumb">Workspace / Settings</p>
            <h1 class="tv-page-title">Settings</h1>
            <p class="tv-page-copy">
              Manage the browser-level OpenAI key used for AI chat, semantic task search, and duplicate detection.
            </p>

            <section class="tv-panel tv-settings-panel" style="border-top:3px solid var(--tv-blue);">
              <div class="tv-panel-header">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M8 2L9.5 6.5L14 8L9.5 9.5L8 14L6.5 9.5L2 8L6.5 6.5L8 2Z" stroke="var(--tv-blue)" stroke-width="1.5" stroke-linejoin="round"/>
                    </svg>
                    <h2 class="tv-panel-title">OpenAI API key</h2>
                  </div>
                  <p class="tv-panel-copy">
                    Attach your own key for AI chat, semantic search, and duplicate detection. Leave empty to use the backend default.
                  </p>
                </div>
                <div style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;flex-shrink:0;"
                  [style.background]="hasSavedOpenAiApiKey() ? 'rgba(34,160,107,0.1)' : 'var(--tv-surface-muted)'"
                  [style.border]="hasSavedOpenAiApiKey() ? '1px solid rgba(34,160,107,0.2)' : '1px solid var(--tv-border)'"
                >
                  <span style="width:7px;height:7px;border-radius:999px;flex-shrink:0;"
                    [style.background]="hasSavedOpenAiApiKey() ? '#4ade80' : '#dfe1e6'"
                  ></span>
                  <span style="font-size:0.72rem;font-weight:700;"
                    [style.color]="hasSavedOpenAiApiKey() ? '#216e4e' : 'var(--tv-copy-soft)'"
                  >{{ hasSavedOpenAiApiKey() ? 'Key saved' : 'No key' }}</span>
                </div>
              </div>

              <div class="tv-panel-body">
                <form class="tv-settings-form" (submit)="saveOpenAiSettings($event)">
                  <label class="tv-field">
                    <span class="tv-field-label">API key</span>
                    <input
                      class="tv-input"
                      type="password"
                      placeholder="sk-proj-..."
                      [value]="settingsForm.controls.openAiApiKey.value"
                      (input)="updateOpenAiApiKeyInput($event)"
                    />
                  </label>

                  <div class="tv-settings-actions">
                    <button class="tv-primary-btn" type="submit">Save key</button>
                    <button class="tv-ghost-btn" type="button" (click)="clearOpenAiSettings()">Clear</button>
                    <span class="tv-settings-status" [class.is-empty]="!hasSavedOpenAiApiKey()">
                      {{ hasSavedOpenAiApiKey() ? 'Custom key active for this browser session.' : 'Using the backend default key.' }}
                    </span>
                  </div>
                </form>
              </div>
            </section>
          </section>
        </div>

        <ng-template #loggedOut></ng-template>
      </div>
    </main>
  `,
})
export class SettingsPageComponent {
  protected readonly authService = inject(AuthService);
  private readonly settingsService = inject(SettingsService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);

  protected readonly hasSavedOpenAiApiKey = computed(() =>
    Boolean(this.settingsService.openAiApiKey()),
  );
  protected readonly settingsForm = this.fb.nonNullable.group({
    openAiApiKey: [this.settingsService.openAiApiKey()],
  });

  constructor() {
    if (!this.authService.isAuthenticated()) {
      void this.router.navigateByUrl('/login');
    }
  }

  userInitials(): string {
    const user = this.authService.user();
    if (!user) {
      return 'TV';
    }

    return `${user.firstName[0] ?? ''}${user.lastName[0] ?? ''}`.toUpperCase();
  }

  updateOpenAiApiKeyInput(event: Event): void {
    this.settingsForm.controls.openAiApiKey.setValue(
      (event.target as HTMLInputElement).value,
    );
  }

  saveOpenAiSettings(event: SubmitEvent): void {
    event.preventDefault();
    this.settingsService.saveOpenAiApiKey(this.settingsForm.controls.openAiApiKey.value);
    this.settingsForm.controls.openAiApiKey.setValue(this.settingsService.openAiApiKey());
  }

  clearOpenAiSettings(): void {
    this.settingsService.clearOpenAiApiKey();
    this.settingsForm.controls.openAiApiKey.setValue('');
  }
}
