import { TestBed } from '@angular/core/testing';
import { ExpensesService } from '../../gastos/data/expenses.service';
import { IncomesService } from '../../ingresos/data/incomes.service';
import { ResumenService } from './resumen.service';

describe('ResumenService', () => {
  let service: ResumenService;
  let incomesService: IncomesService;
  let expensesService: ExpensesService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ResumenService);
    incomesService = TestBed.inject(IncomesService);
    expensesService = TestBed.inject(ExpensesService);
    service.setYear(2026);
    service.setPerson('Todos');
  });

  it('starts with zero totals when there are no records', () => {
    const kpis = service.kpis();
    expect(kpis.totalIncomeYTD).toBe(0);
    expect(kpis.totalExpenseYTD).toBe(0);
    expect(kpis.balanceYTD).toBe(0);
    expect(kpis.averageIncomeMonthly).toBe(0);
    expect(kpis.averageExpenseMonthly).toBe(0);
    expect(kpis.savingsRateYTD).toBe(0);
    expect(kpis.monthsWithDataCount).toBe(0);
  });

  it('calculates monthly summary rows, balances and savings rate correctly', () => {
    // Agregar ingreso en Enero para Benny
    incomesService.addIncome({
      date: '2026-01-15',
      person: 'Benny',
      source: 'Salario',
      description: 'Nómina',
      amount: 4_000_000,
    });
    // Agregar ingreso en Enero para Charlie
    incomesService.addIncome({
      date: '2026-01-20',
      person: 'Charlie',
      source: 'Salario',
      description: 'Nómina',
      amount: 6_000_000,
    });
    // Agregar gasto en Enero para Compartido
    expensesService.addExpense({
      date: '2026-01-10',
      person: 'Compartido',
      category: 'Hogar',
      description: 'Arriendo',
      amount: 4_000_000,
    });

    const rows = service.summaryRows();
    const enero = rows[0];

    expect(enero.hasData).toBe(true);
    expect(enero.incomeBenny).toBe(4_000_000);
    expect(enero.incomeCharlie).toBe(6_000_000);
    expect(enero.totalIncome).toBe(10_000_000);
    expect(enero.expenseCompartido).toBe(4_000_000);
    expect(enero.totalExpense).toBe(4_000_000);
    expect(enero.balance).toBe(6_000_000);
    expect(enero.cumulativeBalance).toBe(6_000_000);
    expect(enero.savingsRate).toBe(60);

    const kpis = service.kpis();
    expect(kpis.totalIncomeYTD).toBe(10_000_000);
    expect(kpis.totalExpenseYTD).toBe(4_000_000);
    expect(kpis.balanceYTD).toBe(6_000_000);
    expect(kpis.monthsWithDataCount).toBe(1);
    expect(kpis.averageIncomeMonthly).toBe(10_000_000);
    expect(kpis.averageExpenseMonthly).toBe(4_000_000);
    expect(kpis.savingsRateYTD).toBe(60);
  });

  it('filters summary rows when a specific person is selected', () => {
    service.setPerson('Benny');
    const kpis = service.kpis();
    expect(kpis.totalIncomeYTD).toBe(0);
    expect(service.person()).toBe('Benny');
  });

  it('invalidates cached dbRows and recalculates summaryRows immediately when expenses or incomes mutate', () => {
    // 1. Flush initial effect before populating cached dbRows
    TestBed.flushEffects();

    // 2. Simular un estado inicial en caché desde la vista SQL v_monthly_summary
    service.dbRows.set({
      1: {
        year: 2026,
        month: 1,
        income_benny: 5_000_000,
        income_charlie: 0,
        total_income: 5_000_000,
        expense_benny: 1_000_000,
        expense_charlie: 0,
        expense_compartido: 0,
        total_expense: 1_000_000,
        balance: 4_000_000,
        savings_rate: 80,
      },
    });

    expect(service.summaryRows()[0].balance).toBe(4_000_000);

    // Espiar loadYearSummary para que no sobreescriba dbRows durante la verificación inmediata en memoria
    const loadSpy = vi.spyOn(service, 'loadYearSummary').mockResolvedValue();

    // 3. Registrar ingreso y gasto en memoria
    incomesService.addIncome({
      date: '2026-01-10',
      person: 'Benny',
      source: 'Salario',
      description: 'Salario Enero',
      amount: 5_000_000,
    });
    expensesService.addExpense({
      date: '2026-01-12',
      person: 'Benny',
      category: 'Hogar',
      description: 'Servicios',
      amount: 2_000_000,
    });

    // Ejecutar el effect reactivo
    TestBed.flushEffects();

    // 4. Verificar que dbRows fue invalidado a null y summaryRows recalculó al instante con el nuevo balance (3_000_000)
    expect(service.dbRows()).toBeNull();
    expect(service.summaryRows()[0].totalIncome).toBe(5_000_000);
    expect(service.summaryRows()[0].totalExpense).toBe(2_000_000);
    expect(service.summaryRows()[0].balance).toBe(3_000_000);
    expect(loadSpy).toHaveBeenCalledWith(2026);
  });

  it('invalidateSummary resets dbRows to null and triggers loadYearSummary', () => {
    service.dbRows.set({
      1: {
        year: 2026,
        month: 1,
        income_benny: 3_000_000,
        income_charlie: 0,
        total_income: 3_000_000,
        expense_benny: 500_000,
        expense_charlie: 0,
        expense_compartido: 0,
        total_expense: 500_000,
        balance: 2_500_000,
        savings_rate: 83.33,
      },
    });

    const loadSpy = vi.spyOn(service, 'loadYearSummary').mockResolvedValue();

    service.invalidateSummary();

    expect(service.dbRows()).toBeNull();
    expect(loadSpy).toHaveBeenCalledWith(2026);
  });
});
