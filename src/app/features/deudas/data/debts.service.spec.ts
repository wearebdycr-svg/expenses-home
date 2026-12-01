import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../core/services/toast.service';
import { DebtsService } from './debts.service';
import { ExpensesService } from '../../gastos/data/expenses.service';
import {
  calculateAmortization,
  calculateMonthlyPayment,
  calculateMonthlyRate,
  generateDebtId,
} from './debt.model';

describe('DebtsService', () => {
  let service: DebtsService;
  let expensesService: ExpensesService;

  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-30T12:00:00Z'));
    TestBed.configureTestingModule({});
    service = TestBed.inject(DebtsService);
    expensesService = TestBed.inject(ExpensesService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('calculates French amortization properly matching the mockup values', () => {
    // Hipoteca: 64.5M saldo, 700k cuota, 8.5% tasa EA -> 146 meses
    const hipoteca = calculateAmortization({
      currentBalance: 64_500_000,
      monthlyPayment: 700_000,
      annualInterestRate: 8.5,
    });
    expect(hipoteca.remainingMonths).toBe(146);

    // Vehículo: 14.2M saldo, 450k cuota, 10.2% tasa -> 37 meses
    const vehiculo = calculateAmortization({
      currentBalance: 14_200_000,
      monthlyPayment: 450_000,
      annualInterestRate: 10.2,
    });
    expect(vehiculo.remainingMonths).toBe(37);

    // Tarjeta: 3.8M saldo, 500k cuota, 24.0% tasa -> 9 meses
    const tarjeta = calculateAmortization({
      currentBalance: 3_800_000,
      monthlyPayment: 500_000,
      annualInterestRate: 24.0,
    });
    expect(tarjeta.remainingMonths).toBe(9);
  });

  it('implements official financial formulas for French amortization and remaining months (User Story Acceptance Test)', async () => {
    // Caso Captura:
    // Monto Original: 112.500.000, Plazo: 60 meses, Tasa Anual EA: 15.4% (0.154), Fecha: 30/09/2026
    const P = 112_500_000;
    const n = 60;
    const EA = 15.4;
    const startDate = '2026-09-30';

    // 1. Tasa Mensual (i_m): (1 + 0.154)^(1/12) - 1 ≈ 1.2008%
    const im = calculateMonthlyRate(EA);
    expect(im).toBeCloseTo(0.0120, 3);

    // 2. Cuota Mensual Fija
    const cuotaCalculada = calculateMonthlyPayment(P, n, EA);
    expect(cuotaCalculada).toBe(2_641_608);

    const cuota = 2_628_784;

    service['debts'].set([
      {
        id: 'debt-acceptance-test',
        name: 'Crédito Principal',
        person: 'Compartido',
        startDate,
        originalAmount: P,
        currentBalance: P,
        monthlyPayment: cuota,
        annualInterestRate: EA,
        totalMonths: n,
        color: '#3b82f6',
        status: 'activa',
      },
    ]);

    // 3. Tras pagar 1 cuota registrada en Gastos:
    await expensesService.addExpense({
      date: '2026-09-30',
      person: 'Compartido',
      category: 'Crédito Principal',
      description: 'Pago cuota 1',
      amount: cuota,
    });

    const liveDebt = service.allDebts().find((d) => d.id === 'debt-acceptance-test')!;

    // Saldo Actual Esperado: ~111.222.082 (esperado alrededor de 111.222.180)
    expect(liveDebt.currentBalance).toBeGreaterThanOrEqual(111_220_000);
    expect(liveDebt.currentBalance).toBeLessThanOrEqual(111_225_000);

    // % Pagado: ~1.13% - 1.14%
    const pct = ((liveDebt.originalAmount - liveDebt.currentBalance) / liveDebt.originalAmount) * 100;
    expect(pct).toBeCloseTo(1.13, 1);

    // Meses Restantes: 59 / 60
    const amort = calculateAmortization(liveDebt, new Date(2026, 8, 30));
    expect(amort.remainingMonths).toBe(59);

    // Fin Proyectado: Agosto de 2031
    expect(amort.projectedDateFormatted.toLowerCase()).toContain('agosto');
    expect(amort.projectedDateFormatted).toContain('2031');
  });

  it('calculates remaining months accurately when totalMonths is defined', () => {
    // 12 months total, 12M original, 1M monthly payment
    const debtStart = calculateAmortization({
      currentBalance: 12_000_000,
      monthlyPayment: 1_000_000,
      annualInterestRate: 0,
      totalMonths: 12,
    });
    expect(debtStart.remainingMonths).toBe(12);

    // After 1 payment of 1M -> 11M remaining -> 11 months
    const debtAfter1Payment = calculateAmortization({
      currentBalance: 11_000_000,
      monthlyPayment: 1_000_000,
      annualInterestRate: 0,
      totalMonths: 12,
    });
    expect(debtAfter1Payment.remainingMonths).toBe(11);

    // After 5 payments -> 7M remaining -> 7 months
    const debtAfter5Payments = calculateAmortization({
      currentBalance: 7_000_000,
      monthlyPayment: 1_000_000,
      annualInterestRate: 0,
      totalMonths: 12,
    });
    expect(debtAfter5Payments.remainingMonths).toBe(7);

    // Settled debt -> 0 months
    const debtSettled = calculateAmortization({
      currentBalance: 0,
      monthlyPayment: 1_000_000,
      annualInterestRate: 0,
      totalMonths: 12,
    });
    expect(debtSettled.remainingMonths).toBe(0);
    expect(debtSettled.projectedDateFormatted).toBe('Liquidada');
  });

  it('adds, updates and deletes a debt', async () => {
    await service.addDebt({
      name: 'Crédito Moto',
      person: 'Benny',
      startDate: '2026-09-01',
      originalAmount: 10_000_000,
      currentBalance: 8_000_000,
      monthlyPayment: 500_000,
      annualInterestRate: 12.0,
    });

    const debts = service.allDebts();
    expect(debts.length).toBeGreaterThan(0);
    const added = debts[debts.length - 1];
    expect(added.name).toBe('Crédito Moto');
    expect(service.summaryKpis().totalDebt).toBeGreaterThanOrEqual(8_000_000);

    // Update
    await service.updateDebt(added.id, {
      ...added,
      currentBalance: 7_500_000,
    });
    expect(service.allDebts().find((d) => d.id === added.id)?.currentBalance).toBe(7_500_000);

    // Delete
    await service.deleteDebt(added.id);
    expect(service.allDebts().find((d) => d.id === added.id)).toBeUndefined();
  });

  it('applies prepayment, reduces balance and adds expense to ExpensesService', async () => {
    await service.addDebt({
      name: 'Tarjeta Visa',
      person: 'Charlie',
      startDate: '2026-09-01',
      originalAmount: 5_000_000,
      currentBalance: 3_000_000,
      monthlyPayment: 400_000,
      annualInterestRate: 20.0,
    });

    const debt = service.allDebts().find((d) => d.name === 'Tarjeta Visa')!;
    const addExpenseSpy = vi.spyOn(expensesService, 'addExpense');

    await service.applyPrepayment({
      debtId: debt.id,
      amount: 500_000,
      date: '2026-09-29',
    });

    // Check balance reduced
    const updated = service.allDebts().find((d) => d.id === debt.id)!;
    expect(updated.currentBalance).toBe(2_500_000);

    // Check expense created in Gastos Diarios
    expect(addExpenseSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Abono a capital: Tarjeta Visa',
        amount: 500_000,
        category: 'Tarjeta Visa',
        person: 'Charlie',
        date: '2026-09-29',
      }),
    );
  });

  it('applies prepayment with TC and delegates to tcService', async () => {
    await service.addDebt({
      name: 'Crédito Moto Nueva',
      person: 'Benny',
      startDate: '2026-07-01',
      originalAmount: 4_000_000,
      currentBalance: 4_000_000,
      monthlyPayment: 300_000,
      annualInterestRate: 12.0,
    });
    const debts = service.allDebts();
    const debt = debts[debts.length - 1];

    const tcService = TestBed.inject((await import('../../tc-compartida/data/tc.service')).TcService);
    const tcSpy = vi.spyOn(tcService, 'addTcExpense').mockResolvedValue({} as any);

    await service.applyPrepayment({
      debtId: debt.id,
      amount: 400_000,
      date: '2026-10-15',
      paymentMethod: 'tc',
      cardId: 'tc-compartida',
    });

    expect(tcSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        cardId: 'tc-compartida',
        amount: 400_000,
        category: 'Crédito Moto Nueva',
        description: '[Deuda: Crédito Moto Nueva] Abono a capital',
      }),
    );
  });

  it('filters debts by person including Compartido', async () => {
    service['debts'].set([
      {
        id: '1',
        name: 'Hipoteca',
        person: 'Compartido',
        startDate: '2026-01-01',
        originalAmount: 80_000_000,
        currentBalance: 64_500_000,
        monthlyPayment: 700_000,
        annualInterestRate: 8.5,
        color: '#3b82f6',
      },
      {
        id: '2',
        name: 'Carro Benny',
        person: 'Benny',
        startDate: '2026-01-01',
        originalAmount: 20_000_000,
        currentBalance: 15_000_000,
        monthlyPayment: 500_000,
        annualInterestRate: 10.0,
        color: '#f59e0b',
      },
      {
        id: '3',
        name: 'Préstamo Charlie',
        person: 'Charlie',
        startDate: '2026-01-01',
        originalAmount: 10_000_000,
        currentBalance: 5_000_000,
        monthlyPayment: 300_000,
        annualInterestRate: 14.0,
        color: '#ef4444',
      },
    ]);

    service.setPerson('Benny');
    // Should include Benny AND Compartido
    const filtered = service.filteredDebts();
    expect(filtered.length).toBe(2);
    expect(filtered.some((d) => d.name === 'Hipoteca')).toBe(true);
    expect(filtered.some((d) => d.name === 'Carro Benny')).toBe(true);
    expect(filtered.some((d) => d.name === 'Préstamo Charlie')).toBe(false);
  });

  it('calculates live balance and auto-settles debt when amortized amount reaches balance', async () => {
    service['debts'].set([
      {
        id: 'debt-auto-settle',
        name: 'Crédito Estudio',
        person: 'Benny',
        startDate: '2026-01-01',
        originalAmount: 2_000_000,
        currentBalance: 2_000_000,
        monthlyPayment: 200_000,
        annualInterestRate: 0,
        color: '#3b82f6',
        status: 'activa',
      },
    ]);

    // Initial check: active with full balance
    let debt = service.allDebts().find((d) => d.id === 'debt-auto-settle')!;
    expect(debt.currentBalance).toBe(2_000_000);
    expect(debt.status).toBe('activa');
    expect(service.activeDebts().some((d) => d.id === 'debt-auto-settle')).toBe(true);

    // Add partial expense
    await expensesService.addExpense({
      date: '2026-09-29',
      person: 'Benny',
      category: 'Crédito Estudio',
      description: 'Pago cuota 1',
      amount: 1_200_000,
    });

    debt = service.allDebts().find((d) => d.id === 'debt-auto-settle')!;
    expect(debt.currentBalance).toBe(800_000);
    expect(debt.status).toBe('activa');

    // Add remaining expense to pay off debt completely
    await expensesService.addExpense({
      date: '2026-09-30',
      person: 'Benny',
      category: 'Crédito Estudio',
      description: 'Pago cuota 2 saldo total',
      amount: 800_000,
    });

    debt = service.allDebts().find((d) => d.id === 'debt-auto-settle')!;
    expect(debt.currentBalance).toBe(0);
    expect(debt.status).toBe('saldada');
    // Once settled, it should no longer be in activeDebts()
    expect(service.activeDebts().some((d) => d.id === 'debt-auto-settle')).toBe(false);
  });

  it('renames expenses in cascade when debt name is updated', async () => {
    service['debts'].set([
      {
        id: 'debt-rename-test',
        name: 'Préstamo Antiguo',
        person: 'Charlie',
        startDate: '2026-01-01',
        originalAmount: 1_000_000,
        currentBalance: 1_000_000,
        monthlyPayment: 100_000,
        annualInterestRate: 5,
        color: '#10b981',
        status: 'activa',
      },
    ]);

    await expensesService.addExpense({
      date: '2026-09-29',
      person: 'Charlie',
      category: 'Préstamo Antiguo',
      description: 'Abono inicial',
      amount: 300_000,
    });

    // Rename debt
    await service.updateDebt('debt-rename-test', {
      name: 'Préstamo Nuevo',
      person: 'Charlie',
      startDate: '2026-01-01',
      originalAmount: 1_000_000,
      currentBalance: 1_000_000,
      monthlyPayment: 100_000,
      annualInterestRate: 5,
    });

    // Check that expense category was updated in cascade
    const expense = expensesService.allExpenses().find((e) => e.description === 'Abono inicial')!;
    expect(expense.category).toBe('Préstamo Nuevo');

    // Live balance should now track with the new name
    const debt = service.allDebts().find((d) => d.id === 'debt-rename-test')!;
    expect(debt.name).toBe('Préstamo Nuevo');
    expect(debt.currentBalance).toBe(700_000);
  });

  it('generates a valid RFC 4122 UUID for new debts', () => {
    const id = generateDebtId();
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(uuidRegex.test(id)).toBe(true);
  });

  it('calculates paidMonths and remainingMonths based on startDate and recorded payments', async () => {
    // 1. Deuda con fecha de inicio hace 2 meses (Julio 2026), plazo 12 meses
    service['debts'].set([
      {
        id: 'debt-past-start-test',
        name: 'Crédito Consumo',
        person: 'Benny',
        startDate: '2026-07-01',
        originalAmount: 12_000_000,
        currentBalance: 12_000_000,
        monthlyPayment: 1_000_000,
        annualInterestRate: 0,
        totalMonths: 12,
        color: '#3b82f6',
        status: 'activa',
      },
    ]);

    // Meses transcurridos desde 01/07/2026: 2 meses pagados, 10 meses restantes
    const initialLiveDebt = service.allDebts().find((d) => d.id === 'debt-past-start-test')!;
    const initialAmort = calculateAmortization(initialLiveDebt);
    expect(initialAmort.paidMonths).toBe(2);
    expect(initialAmort.remainingMonths).toBe(10);

    // Tras registrar el pago de septiembre en Gastos: 3 meses pagados, 9 meses restantes
    await expensesService.addExpense({
      date: '2026-09-30',
      person: 'Benny',
      category: 'Crédito Consumo',
      description: 'Pago cuota 3',
      amount: 1_000_000,
    });

    const afterPaymentLiveDebt = service.allDebts().find((d) => d.id === 'debt-past-start-test')!;
    const afterPaymentAmort = calculateAmortization(afterPaymentLiveDebt);
    expect(afterPaymentAmort.paidMonths).toBe(3);
    expect(afterPaymentAmort.remainingMonths).toBe(9);
  });

  it('calculates 0 paid months and full remaining months when debt starts today', async () => {
    // Deuda que inicia hoy (30/09/2026), 12 meses
    service['debts'].set([
      {
        id: 'debt-today-start-test',
        name: 'Crédito Hoy',
        person: 'Charlie',
        startDate: '2026-09-30',
        originalAmount: 6_000_000,
        currentBalance: 6_000_000,
        monthlyPayment: 500_000,
        annualInterestRate: 0,
        totalMonths: 12,
        color: '#f59e0b',
        status: 'activa',
      },
    ]);

    const initialLive = service.allDebts().find((d) => d.id === 'debt-today-start-test')!;
    const initialAmort = calculateAmortization(initialLive);
    expect(initialAmort.paidMonths).toBe(0);
    expect(initialAmort.remainingMonths).toBe(12);

    // Pago registrado hoy
    await expensesService.addExpense({
      date: '2026-09-30',
      person: 'Charlie',
      category: 'Crédito Hoy',
      description: 'Pago cuota 1',
      amount: 500_000,
    });

    const afterLive = service.allDebts().find((d) => d.id === 'debt-today-start-test')!;
    const afterAmort = calculateAmortization(afterLive);
    expect(afterAmort.paidMonths).toBe(1);
    expect(afterAmort.remainingMonths).toBe(11);
  });

  describe('optimistic rollback and localStorage restoration (REQ-UX-01)', () => {
    it('rolls back addDebt, updateDebt, deleteDebt and addPrepayment on Supabase error or network rejection', async () => {
      await service.addDebt({
        name: 'Crédito Base',
        person: 'Benny',
        startDate: '2026-09-01',
        originalAmount: 5_000_000,
        currentBalance: 4_000_000,
        monthlyPayment: 400_000,
        annualInterestRate: 12.0,
      });

      const baseDebt = service.debts()[0];
      expect(service.debts().length).toBe(1);

      const supabase = TestBed.inject(SupabaseService);
      const toastService = TestBed.inject(ToastService);
      const errorToastSpy = vi.spyOn(toastService, 'error');
      const originalClient = supabase.client;

      const singleSpy = vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { message: 'Debt insert error' } })
        .mockRejectedValueOnce(new Error('Debt insert network error'));

      const updateEqSpy = vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { message: 'Debt update error' } })
        .mockRejectedValueOnce(new Error('Debt update network error'));

      const deleteEqSpy = vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { message: 'Debt delete error' } })
        .mockRejectedValueOnce(new Error('Debt delete network error'));

      (supabase as unknown as { client: unknown }).client = {
        from: () => ({
          insert: () => ({ select: () => ({ single: singleSpy }) }),
          update: () => ({ eq: updateEqSpy }),
          delete: () => ({ eq: deleteEqSpy }),
        }),
      };

      try {
        // 1. addDebt error & network error
        await service.addDebt({
          name: 'Crédito Fallido DB',
          person: 'Charlie',
          startDate: '2026-09-01',
          originalAmount: 2_000_000,
          currentBalance: 2_000_000,
          monthlyPayment: 200_000,
          annualInterestRate: 10.0,
        });
        expect(service.debts().length).toBe(1);
        expect(JSON.parse(localStorage.getItem('expenses_home_debts_v2') || '[]').length).toBe(1);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Debt insert error'));

        await service.addDebt({
          name: 'Crédito Fallido Red',
          person: 'Charlie',
          startDate: '2026-09-01',
          originalAmount: 2_000_000,
          currentBalance: 2_000_000,
          monthlyPayment: 200_000,
          annualInterestRate: 10.0,
        });
        expect(service.debts().length).toBe(1);
        expect(JSON.parse(localStorage.getItem('expenses_home_debts_v2') || '[]').length).toBe(1);
        expect(errorToastSpy).toHaveBeenCalledWith(
          expect.stringContaining('Debt insert network error'),
        );

        // 2. updateDebt error & network error
        await service.updateDebt(baseDebt.id, {
          ...baseDebt,
          name: 'Nombre Fallido 1',
          currentBalance: 1_000_000,
        });
        expect(service.debts()[0].name).toBe('Crédito Base');
        expect(service.debts()[0].currentBalance).toBe(4_000_000);
        expect(JSON.parse(localStorage.getItem('expenses_home_debts_v2') || '[]')[0].name).toBe(
          'Crédito Base',
        );
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Debt update error'));

        await service.updateDebt(baseDebt.id, {
          ...baseDebt,
          name: 'Nombre Fallido 2',
          currentBalance: 1_000_000,
        });
        expect(service.debts()[0].name).toBe('Crédito Base');
        expect(errorToastSpy).toHaveBeenCalledWith(
          expect.stringContaining('Debt update network error'),
        );

        // 3. deleteDebt error & network error
        await service.deleteDebt(baseDebt.id);
        expect(service.debts().length).toBe(1);
        expect(service.debts()[0].id).toBe(baseDebt.id);
        expect(JSON.parse(localStorage.getItem('expenses_home_debts_v2') || '[]').length).toBe(1);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Debt delete error'));

        await service.deleteDebt(baseDebt.id);
        expect(service.debts().length).toBe(1);
        expect(errorToastSpy).toHaveBeenCalledWith(
          expect.stringContaining('Debt delete network error'),
        );

        // 4. addPrepayment rollback on error
        const addExpSpy = vi
          .spyOn(expensesService, 'addExpense')
          .mockRejectedValueOnce(new Error('Prepayment failed'));
        await service.addPrepayment({
          debtId: baseDebt.id,
          amount: 500_000,
          date: '2026-09-30',
        });
        expect(service.debts().length).toBe(1);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Prepayment failed'));
        addExpSpy.mockRestore();
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });
  });
});
