// See AGENTS.md §1.3 — promise-based confirmation dialogs.
import { Injectable, signal } from '@angular/core';

export interface DialogButton {
  label: string;
  /** Value resolved when the button is clicked. */
  value: string;
  kind?: 'primary' | 'danger' | 'ghost';
}

export interface DialogConfig {
  title: string;
  lines: string[];
  buttons: DialogButton[];
}

/**
 * Minimal promise-based modal host. `open()` returns a promise that resolves
 * with the value of the button the user clicks.
 */
@Injectable({ providedIn: 'root' })
export class DialogService {
  readonly dialog = signal<DialogConfig | null>(null);

  private resolver: ((value: string) => void) | null = null;

  open(config: DialogConfig): Promise<string> {
    this.dialog.set(config);
    return new Promise<string>((resolve) => {
      this.resolver = resolve;
    });
  }

  resolve(value: string): void {
    const resolver = this.resolver;
    this.resolver = null;
    this.dialog.set(null);
    resolver?.(value);
  }
}
