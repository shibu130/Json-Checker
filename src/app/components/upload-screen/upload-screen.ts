// See AGENTS.md §1.2 & §4.1 — JSON upload + project backup import.
import { Component, inject, signal } from '@angular/core';
import { SessionService } from '../../services/session.service';
import type { JsonValue } from '../../models/session';
import { duplicateKeyChoices } from '../../utils/duplicate-keys';

@Component({
  selector: 'app-upload-screen',
  imports: [],
  templateUrl: './upload-screen.html',
  styleUrl: './upload-screen.scss',
})
export class UploadScreen {
  private readonly session = inject(SessionService);

  protected readonly error = signal<string>('');
  protected readonly dragging = signal(false);

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      void this.loadFile(file);
    }
    input.value = '';
  }

  onBackupSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      void this.loadBackup(file);
    }
    input.value = '';
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  onDragLeave(): void {
    this.dragging.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void this.loadFile(file);
    }
  }

  private async loadFile(file: File): Promise<void> {
    this.error.set('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as JsonValue;
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('The JSON file must contain an object of key/value strings.');
      }
      // Duplicate keys are silently collapsed by JSON.parse (last value wins).
      // Record them so the user can pick which value to keep — in the workspace,
      // not via a popup.
      const choices = duplicateKeyChoices(text);
      const name = file.name.replace(/\.json$/i, '');
      this.session.setDuplicateChoices(choices);
      this.session.loadEnglishSource(parsed, name);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Could not read the file.');
    }
  }

  private async loadBackup(file: File): Promise<void> {
    this.error.set('');
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      this.session.importProjectBackup(parsed);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Could not read the file.');
    }
  }
}
