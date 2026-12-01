import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Icon } from '../../shared/ui/icon/icon';
import { Select, type SelectOption } from '../../shared/ui/select/select';
import { ConfirmDialogService } from '../../shared/ui/confirm-dialog/confirm-dialog.service';
import { ToastService } from '../../core/services/toast.service';
import { FixedExpensesService } from './data/fixed-expenses.service';
import type {
  EstadoVencimiento,
  FixedExpense,
  FixedExpenseDraft,
} from './data/fixed-expense.model';
import { FixedExpenseModal } from './components/fixed-expense-modal/fixed-expense-modal';
import type { ExpensePerson } from '../gastos/data/expense.model';
import { MONTHS } from '../gastos/data/expense.model';

@Component({
  selector: 'app-gastos-fijos-page',
  standalone: true,
  imports: [CommonModule, Icon, Select, FixedExpenseModal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './gastos-fijos.html',
  styleUrl: './gastos-fijos.css',
})
export class GastosFijosPage {
  protected readonly service = inject(FixedExpensesService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly toastService = inject(ToastService);

  protected readonly isModalOpen = signal(false);
  protected readonly editingFixedExpense = signal<FixedExpense | null>(null);
  protected readonly showYearHistoryModal = signal(false);
  protected readonly historyExpense = signal<FixedExpense | null>(null);

  protected readonly monthsList = MONTHS;

  protected readonly currentMonthName = computed(() => {
    return MONTHS[this.service.selectedMonth() - 1] ?? '';
  });

  protected readonly monthOptions: readonly SelectOption<number>[] = MONTHS.map((name, index) => ({
    value: index + 1,
    label: name,
  }));

  protected readonly yearOptions: readonly SelectOption<number>[] = [
    { value: 2025, label: '2025' },
    { value: 2026, label: '2026' },
    { value: 2027, label: '2027' },
  ];

  protected readonly personOptions: readonly SelectOption<ExpensePerson | 'Todos'>[] = [
    { value: 'Todos', label: 'Todos' },
    { value: 'Compartido', label: 'Compartido' },
    { value: 'Charlie', label: 'Charlie' },
    { value: 'Benny', label: 'Benny' },
  ];

  protected openCreateModal(): void {
    this.editingFixedExpense.set(null);
    this.isModalOpen.set(true);
  }

  protected openEditModal(fixed: FixedExpense): void {
    this.editingFixedExpense.set(fixed);
    this.isModalOpen.set(true);
  }

  protected closeModal(): void {
    this.isModalOpen.set(false);
    this.editingFixedExpense.set(null);
  }

  protected async onSave(draft: FixedExpenseDraft): Promise<void> {
    const current = this.editingFixedExpense();
    try {
      if (current) {
        await this.service.updateFixedExpense(current.id, draft);
        this.toastService.success(`Gasto fijo "${draft.name}" actualizado`);
      } else {
        await this.service.addFixedExpense(draft);
        this.toastService.success(`Gasto fijo "${draft.name}" creado`);
      }
      this.closeModal();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error inesperado';
      this.toastService.error(`No se pudo guardar el gasto fijo: ${message}`);
    }
  }

  protected async onDelete(fixed: FixedExpense): Promise<void> {
    const confirmed = await this.confirmDialog.confirm({
      title: 'Eliminar gasto fijo',
      message: `¿Estás seguro de eliminar el gasto fijo "${fixed.name}"?`,
      confirmText: 'Eliminar',
      confirmVariant: 'danger',
    });
    if (!confirmed) return;

    try {
      await this.service.deleteFixedExpense(fixed.id);
      this.toastService.success(`Gasto fijo "${fixed.name}" eliminado`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error inesperado';
      this.toastService.error(`No se pudo eliminar el gasto fijo: ${message}`);
    }
  }

  protected openYearlyHistory(fixed: FixedExpense): void {
    this.historyExpense.set(fixed);
    this.showYearHistoryModal.set(true);
  }

  protected closeYearlyHistory(): void {
    this.showYearHistoryModal.set(false);
    this.historyExpense.set(null);
  }

  protected getYearlyHistory() {
    const fixed = this.historyExpense();
    if (!fixed) return [];
    return this.service.getYearlyHistoryForFixedExpense(fixed.id, this.service.selectedYear());
  }

  protected getEstadoVencimientoLabel(estado: EstadoVencimiento, diasRestantes: number): string {
    switch (estado) {
      case 'al_dia':
        return `Al día (${diasRestantes}d)`;
      case 'proximo':
        return `Próximo (${diasRestantes}d)`;
      case 'vence_hoy':
        return '¡Vence hoy!';
      case 'vencido':
        return `Vencido (${Math.abs(diasRestantes)}d)`;
    }
  }

  protected formatCOP(val: number): string {
    return '$' + Math.round(val).toLocaleString('es-CO');
  }
}
