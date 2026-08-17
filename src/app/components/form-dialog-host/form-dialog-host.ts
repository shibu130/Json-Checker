// See AGENTS.md §1.2 — form dialog renderer.
import { Component, effect, HostListener, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FormDialogService } from '../../services/form-dialog.service';

@Component({
  selector: 'app-form-dialog-host',
  imports: [FormsModule],
  templateUrl: './form-dialog-host.html',
  styleUrl: './form-dialog-host.scss',
})
export class FormDialogHost {
  protected readonly dialog = inject(FormDialogService);

  /** Live form values, keyed by field name. */
  protected readonly model = signal<Record<string, string>>({});

  constructor() {
    // Re-initialize the form model whenever a new dialog opens.
    effect(() => {
      const config = this.dialog.dialog();
      if (!config) {
        return;
      }
      const model: Record<string, string> = {};
      for (const field of config.fields) {
        model[field.name] = field.initial ?? '';
      }
      this.model.set(model);
    });
  }

  protected onSubmit(): void {
    this.dialog.submit({ ...this.model() });
  }

  /** Escape cancels the open form dialog (standard modal behavior). */
  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.dialog.dialog() !== null) {
      event.preventDefault();
      this.dialog.cancel();
    }
  }
}
