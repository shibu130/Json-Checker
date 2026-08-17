// See AGENTS.md §1.3 — promise-based form dialogs.
import { Injectable, signal } from '@angular/core';

export interface FormField {
  name: string;
  label: string;
  placeholder?: string;
  /** 'text' (default), 'password' or 'select'. */
  type?: 'text' | 'password' | 'select';
  /** Options for a 'select' field. */
  options?: string[];
  initial?: string;
}

export interface FormDialogConfig {
  title: string;
  lines?: string[];
  fields: FormField[];
  submitLabel: string;
}

/**
 * Promise-based modal host for simple forms (one or more text inputs).
 * `open()` resolves with the entered values, or `null` when cancelled.
 */
@Injectable({ providedIn: 'root' })
export class FormDialogService {
  readonly dialog = signal<FormDialogConfig | null>(null);

  private resolver: ((values: Record<string, string> | null) => void) | null = null;

  open(config: FormDialogConfig): Promise<Record<string, string> | null> {
    this.dialog.set(config);
    return new Promise<Record<string, string> | null>((resolve) => {
      this.resolver = resolve;
    });
  }

  submit(values: Record<string, string>): void {
    const resolver = this.resolver;
    this.resolver = null;
    this.dialog.set(null);
    resolver?.(values);
  }

  cancel(): void {
    const resolver = this.resolver;
    this.resolver = null;
    this.dialog.set(null);
    resolver?.(null);
  }
}
