import { ChangeDetectionStrategy, Component, HostListener, inject } from '@angular/core';
import { ConfirmDialogService } from './confirm-dialog.service';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-confirm-dialog',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.css',
})
export class ConfirmDialogComponent {
  protected readonly dialogService = inject(ConfirmDialogService);

  @HostListener('window:keydown.escape')
  protected onEscape(): void {
    if (this.dialogService.state().isOpen) {
      this.dialogService.handleCancel();
    }
  }

  protected onBackdropClick(): void {
    this.dialogService.handleCancel();
  }
}
