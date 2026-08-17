// See AGENTS.md §1.2 — root shell: header, theme, new-session flow.
import { Component, computed, effect, HostListener, inject } from '@angular/core';
import { SessionService } from './services/session.service';
import { DialogService } from './services/dialog.service';
import { DownloadService } from './services/download.service';
import { UploadScreen } from './components/upload-screen/upload-screen';
import { Workspace } from './components/workspace/workspace';
import { DialogHost } from './components/dialog-host/dialog-host';
import { FormDialogHost } from './components/form-dialog-host/form-dialog-host';

@Component({
  selector: 'app-root',
  imports: [UploadScreen, Workspace, DialogHost, FormDialogHost],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly session = inject(SessionService);
  private readonly dialog = inject(DialogService);
  private readonly download = inject(DownloadService);

  /** Resolved theme: stored preference, or the system preference when unset. */
  protected readonly theme = computed(() => {
    const stored = this.session.ui().theme;
    if (stored) {
      return stored;
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  constructor() {
    this.session.initialize();
    // Apply the Bootstrap 5 color mode to the document.
    effect(() => {
      const theme = this.theme();
      document.documentElement.setAttribute('data-bs-theme', theme);
      document.documentElement.style.colorScheme = theme;
    });
  }

  protected toggleTheme(): void {
    this.session.updateUi({ theme: this.theme() === 'dark' ? 'light' : 'dark' });
  }

  /**
   * New Session flow. Never silently destroys an active project:
   * - No active project -> reset to a fresh empty session immediately.
   * - Active project, no unsaved changes -> confirm dialog.
   * - Active project with unsaved changes -> warning dialog offering to
   *   download the project, cancel, or start a new session anyway.
   */
  async onNewSession(): Promise<void> {
    if (!this.session.hasProject()) {
      this.session.startNewSession();
      return;
    }

    let value: string;
    if (this.session.dirty()) {
      value = await this.dialog.open({
        title: '⚠ Current project has changes',
        lines: [
          'You have an active localization project.',
          'Your work is stored temporarily in this browser tab. Make sure you have downloaded any files you want to keep.',
        ],
        buttons: [
          { label: 'Download Project', value: 'download', kind: 'primary' },
          { label: 'Cancel', value: 'cancel' },
          { label: 'Start New Session', value: 'start', kind: 'danger' },
        ],
      });
      if (value === 'download') {
        this.session.flush();
        await this.download.downloadProjectZip();
        await this.onNewSession();
        return;
      }
    } else {
      value = await this.dialog.open({
        title: 'Start a New Session?',
        lines: [
          'Your current project is stored temporarily in this browser session.',
          'Starting a new session will clear the current localization project from this tab.',
          'Make sure you have downloaded any files you want to keep.',
        ],
        buttons: [
          { label: 'Cancel', value: 'cancel' },
          { label: 'Start New Session', value: 'start', kind: 'danger' },
        ],
      });
    }

    if (value === 'start') {
      this.session.startNewSession();
    }
  }

  /**
   * Warns before the tab is closed/reloaded while a project exists. The
   * project lives only in this tab's sessionStorage, so closing the tab would
   * destroy it — the user should download results first.
   */
  @HostListener('window:beforeunload', ['$event'])
  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.session.hasProject() || this.session.dirty()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
}
