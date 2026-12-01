import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { Badge } from '../../../../shared/ui/badge/badge';
import { Icon } from '../../../../shared/ui/icon/icon';
import { ConfirmDialogService } from '../../../../shared/ui/confirm-dialog/confirm-dialog.service';
import {
  PERSON_COLORS,
  SOURCE_COLORS,
  formatCOP,
  formatDisplayDate,
  type Income,
} from '../../data/income.model';
import { IncomesService } from '../../data/incomes.service';

@Component({
  selector: 'app-income-table',
  imports: [Badge, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './income-table.html',
  styleUrl: './income-table.css',
})
export class IncomeTable {
  private readonly incomesService = inject(IncomesService);
  private readonly confirmDialog = inject(ConfirmDialogService);

  edit = output<Income>();

  protected readonly incomes = this.incomesService.filteredIncomes;
  protected readonly personColors = PERSON_COLORS;
  protected readonly sourceColors = SOURCE_COLORS;
  protected readonly formatCOP = formatCOP;
  protected readonly formatDisplayDate = formatDisplayDate;

  protected onEdit(income: Income): void {
    this.edit.emit(income);
  }

  protected async onDelete(income: Income): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: 'Eliminar ingreso',
      message: `¿Eliminar el ingreso "${income.description}"?`,
      confirmText: 'Eliminar',
      confirmVariant: 'danger',
    });
    if (confirmed) {
      void this.incomesService.deleteIncome(income.id);
    }
  }
}
