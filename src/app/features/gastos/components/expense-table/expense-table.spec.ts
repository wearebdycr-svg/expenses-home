import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ExpensesService } from '../../data/expenses.service';
import { ConfirmDialogService } from '../../../../shared/ui/confirm-dialog/confirm-dialog.service';
import { ExpenseTable } from './expense-table';

describe('ExpenseTable', () => {
  let fixture: ComponentFixture<ExpenseTable>;
  let component: ExpenseTable;
  let service: ExpensesService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ExpenseTable] }).compileComponents();
    fixture = TestBed.createComponent(ExpenseTable);
    component = fixture.componentInstance;
    service = TestBed.inject(ExpensesService);
    service.setYear(2026);
    service.setMonth(7);
    fixture.detectChanges();
  });

  it('shows the empty-state message when there are no expenses', () => {
    const empty = fixture.nativeElement.querySelector('.empty-state');
    expect(empty?.textContent).toContain('No hay gastos registrados para el período seleccionado.');
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
  });

  it('renders rows with count when expenses exist', () => {
    service.addExpense({
      date: '2026-07-28',
      person: 'Compartido',
      category: 'Mercado',
      description: 'Supermercado',
      amount: 161_657,
    });
    fixture.detectChanges();

    const rows = fixture.nativeElement.querySelectorAll('tbody tr');
    expect(rows.length).toBe(1);
    expect(fixture.nativeElement.querySelector('.table-count').textContent).toContain('1 registros');
  });

  it('emits edit with the clicked expense', () => {
    service.addExpense({
      date: '2026-07-28',
      person: 'Compartido',
      category: 'Mercado',
      description: 'Supermercado',
      amount: 161_657,
    });
    fixture.detectChanges();

    const spy = vi.fn();
    component.edit.subscribe(spy);

    fixture.nativeElement.querySelector('.icon-btn--edit').click();
    expect(spy).toHaveBeenCalledWith(service.filteredExpenses()[0]);
  });

  it('deletes the expense when user confirms', async () => {
    await service.addExpense({
      date: '2026-07-28',
      person: 'Compartido',
      category: 'Mercado',
      description: 'Supermercado',
      amount: 161_657,
    });
    fixture.detectChanges();

    const confirmDialog = TestBed.inject(ConfirmDialogService);
    vi.spyOn(confirmDialog, 'confirm').mockResolvedValue(true);
    fixture.nativeElement.querySelector('.icon-btn--delete').click();
    await Promise.resolve();
    await Promise.resolve();
    expect(service.filteredExpenses().length).toBe(0);
  });

  it('renders USD and TRM columns properly for USD expenses', () => {
    service.addExpense({
      date: '2026-07-28',
      person: 'Charlie',
      category: 'Viajes',
      description: 'Tour San Juan',
      amount: 315_500,
      currency: 'USD',
      amountUsd: 100,
      exchangeRate: 3155,
    });
    fixture.detectChanges();

    const headers = Array.from(fixture.nativeElement.querySelectorAll('thead th')).map(
      (th: any) => th.textContent.trim(),
    );
    expect(headers).toContain('Gasto en Dólares');
    expect(headers).toContain('TRM');
    expect(headers).toContain('Gasto en Pesos');

    const usdBadge = fixture.nativeElement.querySelector('.badge-usd-value');
    expect(usdBadge?.textContent).toContain('US$ 100.00');

    const trmCell = fixture.nativeElement.querySelector('.trm-value');
    expect(trmCell?.textContent).toContain('$3.155');
  });
});
