import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Icon } from '../../../../shared/ui/icon/icon';
import { ConfirmDialogService } from '../../../../shared/ui/confirm-dialog/confirm-dialog.service';
import type { TcCard, TcCardMetrics } from '../../data/tc-card.model';
import { TcService } from '../../data/tc.service';
import { formatCOP } from '../../data/tc.model';

@Component({
  selector: 'app-tc-cards-grid',
  standalone: true,
  imports: [CommonModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tc-cards-grid.html',
  styleUrl: './tc-cards-grid.css',
})
export class TcCardsGrid {
  protected readonly tcService = inject(TcService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  createCard = output<void>();
  editCard = output<TcCard>();
  selectCard = output<TcCard>();

  protected formatCOP(amount: number): string {
    return formatCOP(amount);
  }

  protected getCardMetrics(cardId: string): TcCardMetrics {
    return this.tcService.getCardMetrics(cardId);
  }

  protected getQuotaPercentage(quotaRemaining: number, quota: number): number {
    if (quota <= 0) return 0;
    return Math.min(100, Math.max(0, (quotaRemaining / quota) * 100));
  }

  protected onSelect(card: TcCard): void {
    this.tcService.selectCard(card);
    this.selectCard.emit(card);
  }

  protected onEdit(event: Event, card: TcCard): void {
    event.stopPropagation();
    this.editCard.emit(card);
  }

  protected async onDelete(event: Event, card: TcCard): Promise<void> {
    event.stopPropagation();
    const confirmed = await this.confirmDialog.confirm({
      title: 'Eliminar tarjeta',
      message: `¿Estás seguro de que deseas eliminar la tarjeta "${card.name}"? Los consumos previos seguirán en la base de datos.`,
      confirmText: 'Eliminar',
      confirmVariant: 'danger',
    });
    if (confirmed) {
      this.tcService.deleteCard(card.id);
    }
  }
}
