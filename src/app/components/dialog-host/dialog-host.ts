// See AGENTS.md §1.2 — confirmation dialog renderer.
import { Component, HostListener, inject } from '@angular/core';
import { DialogService } from '../../services/dialog.service';

@Component({
  selector: 'app-dialog-host',
  imports: [],
  templateUrl: './dialog-host.html',
  styleUrl: './dialog-host.scss',
})
export class DialogHost {
  protected readonly dialog = inject(DialogService);

  /** Escape cancels the open dialog (standard modal behavior). */
  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.dialog.dialog() !== null) {
      event.preventDefault();
      this.dialog.resolve('cancel');
    }
  }
}
