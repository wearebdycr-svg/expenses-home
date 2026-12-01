import { Injectable, signal } from '@angular/core';

export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  confirmVariant?: 'danger' | 'primary';
}

export interface ConfirmDialogState {
  isOpen: boolean;
  options: ConfirmDialogOptions;
  resolve?: (value: boolean) => void;
}

@Injectable({
  providedIn: 'root',
})
export class ConfirmDialogService {
  readonly state = signal<ConfirmDialogState>({
    isOpen: false,
    options: { message: '' },
  });

  confirm(options: string | ConfirmDialogOptions): Promise<boolean> {
    const previous = this.state();
    if (previous.isOpen && previous.resolve) {
      previous.resolve(false);
    }

    const normalized: ConfirmDialogOptions =
      typeof options === 'string' ? { message: options } : options;

    return new Promise<boolean>((resolve) => {
      this.state.set({
        isOpen: true,
        options: {
          title: normalized.title ?? 'Confirmar acción',
          message: normalized.message,
          confirmText: normalized.confirmText ?? 'Confirmar',
          cancelText: normalized.cancelText ?? 'Cancelar',
          confirmVariant: normalized.confirmVariant ?? 'primary',
        },
        resolve,
      });
    });
  }

  handleConfirm(): void {
    const current = this.state();
    if (!current.isOpen) return;
    current.resolve?.(true);
    this.state.set({
      isOpen: false,
      options: { message: '' },
    });
  }

  handleCancel(): void {
    const current = this.state();
    if (!current.isOpen) return;
    current.resolve?.(false);
    this.state.set({
      isOpen: false,
      options: { message: '' },
    });
  }
}
