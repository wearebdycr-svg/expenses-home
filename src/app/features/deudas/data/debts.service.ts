import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../core/services/toast.service';
import { PushNotificationService } from '../../../core/services/push-notification.service';
import { ExpensesService } from '../../gastos/data/expenses.service';
import { TcService } from '../../tc-compartida/data/tc.service';
import type {
  Debt,
  DebtDraft,
  DebtPersonFilter,
  DebtStatus,
  PrepaymentDraft,
} from './debt.model';
import {
  DEBT_PALETTE,
  calculateAmortization,
  calculateMonthlyRate,
  differenceInMonths,
  generate36MonthLabels,
  generateDebtId,
} from './debt.model';

const STORAGE_KEY = 'expenses_home_debts_v2';

export const DEFAULT_DEBTS: Debt[] = [
  {
    id: 'debt-1',
    name: 'Hipoteca Apartamento',
    person: 'Compartido',
    originalAmount: 80_000_000,
    currentBalance: 64_500_000,
    monthlyPayment: 700_000,
    annualInterestRate: 8.5,
    startDate: '2026-07-01',
    color: DEBT_PALETTE[0],
    status: 'activa',
  },
  {
    id: 'debt-2',
    name: 'Crédito Vehículo',
    person: 'Benny',
    originalAmount: 22_000_000,
    currentBalance: 14_200_000,
    monthlyPayment: 450_000,
    annualInterestRate: 10.2,
    startDate: '2026-07-01',
    color: DEBT_PALETTE[1],
    status: 'activa',
  },
  {
    id: 'debt-3',
    name: 'Tarjeta de Crédito',
    person: 'Charlie',
    originalAmount: 5_000_000,
    currentBalance: 3_800_000,
    monthlyPayment: 500_000,
    annualInterestRate: 24.0,
    startDate: '2026-07-01',
    color: DEBT_PALETTE[2],
    status: 'activa',
  },
  {
    id: 'debt-4',
    name: 'Préstamo Personal',
    person: 'Charlie',
    originalAmount: 8_000_000,
    currentBalance: 5_200_000,
    monthlyPayment: 350_000,
    annualInterestRate: 15.5,
    startDate: '2026-07-01',
    color: DEBT_PALETTE[3],
    status: 'activa',
  },
];

@Injectable({ providedIn: 'root' })
export class DebtsService {
  private readonly supabase = inject(SupabaseService);
  private readonly expensesService = inject(ExpensesService);
  private readonly tcService = inject(TcService);
  private readonly toastService = inject(ToastService);
  private readonly pushNotificationService = inject(PushNotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private realtimeChannel: ReturnType<SupabaseService['client']['channel']> | null = null;
  private lastLocalMutationTime = 0;

  readonly debts = signal<Debt[]>([]);
  readonly error = signal<string | null>(null);

  /**
   * Deudas con saldo pendiente y estado calculados en tiempo real:
   * Saldo Pendiente = Monto Total Inicial - ∑(Monto de Gastos donde categoría = nombre_deuda)
   * Si Saldo Pendiente <= 0, estado = 'saldada'.
   */
  readonly debtsWithLiveBalance = computed<Debt[]>(() => {
    const rawDebts = this.debts();
    const allExpenses = this.expensesService.allExpenses();
    const allTc = this.tcService.allTcExpenses();
    const mergedExpenses = [
      ...allExpenses,
      ...allTc.map((tc) => ({
        id: `tc_${tc.id}`,
        date: tc.date,
        person: tc.person,
        category: tc.category,
        description: tc.description,
        amount: tc.amount,
        createdAt: tc.createdAt,
      })),
    ];

    return rawDebts.map((d) => {
      // 1. Filtrar y ordenar cronológicamente los gastos registrados para esta deuda
      const matchingExpenses = mergedExpenses
        .filter((e) => {
          if (!e.category) return false;
          const cat = e.category.trim().toLowerCase();
          const debtName = d.name.trim().toLowerCase();
          const desc = (e.description || '').toLowerCase();
          return (
            cat === debtName ||
            cat === `deuda: ${debtName}` ||
            cat === `deuda: ${debtName} (inactiva)` ||
            (cat === 'deudas' && desc.includes(debtName)) ||
            desc.includes(`[deuda: ${debtName}]`) ||
            desc.includes(`deuda: ${debtName}`)
          );
        })
        .sort((a, b) => a.date.localeCompare(b.date));

      const im = calculateMonthlyRate(d.annualInterestRate);
      let balance = d.currentBalance ?? d.originalAmount;
      let totalAmortized = 0;
      let paidInstallmentsCount = 0;

      for (const e of matchingExpenses) {
        const desc = (e.description || '').toLowerCase();
        const isPrepayment =
          desc.includes('capital') ||
          (desc.includes('abono') && !desc.includes('cuota'));

        // Si el gasto fue registrado en el sistema antes de la creación de la deuda,
        // su amortización ya está reflejada en el saldo actual base ingresado por el usuario.
        const isPreExistingExpense = Boolean(
          e.createdAt &&
            d.createdAt &&
            new Date(e.createdAt).getTime() < new Date(d.createdAt).getTime() - 60000,
        );

        if (!isPreExistingExpense) {
          if (isPrepayment || im <= 0) {
            // Abono directo a capital o crédito sin intereses
            const amort = Math.min(balance, e.amount);
            balance = Math.max(0, balance - amort);
            totalAmortized += amort;
          } else {
            // Cuota periódica regular con amortización francesa
            const interest = balance * im;
            const amort = Math.min(balance, Math.max(0, e.amount - interest));
            balance = Math.max(0, balance - amort);
            totalAmortized += amort;
          }
        }

        if (!isPrepayment) {
          paidInstallmentsCount += 1;
        }
      }
      const isSettled = balance <= 100 || d.status === 'saldada';
      const status = isSettled ? ('saldada' as const) : ('activa' as const);

      // Cálculo de la cantidad de meses o cuotas pagadas desde la fecha de inicio o primer pago
      const now = new Date();
      const elapsedMonthsFromStart = differenceInMonths(d.startDate, now);

      let paidMonths = Math.max(elapsedMonthsFromStart, paidInstallmentsCount);
      if (elapsedMonthsFromStart > 0 && paidInstallmentsCount > 0) {
        const expensesInCurrentOrFuture = matchingExpenses.filter((e) => {
          const [y, m] = e.date.split('-').map(Number);
          return (
            y > now.getFullYear() ||
            (y === now.getFullYear() && m >= now.getMonth() + 1)
          );
        }).length;
        paidMonths = elapsedMonthsFromStart + expensesInCurrentOrFuture;
      }

      if (isSettled && d.totalMonths) {
        paidMonths = d.totalMonths;
      } else if (d.totalMonths) {
        paidMonths = Math.min(d.totalMonths, paidMonths);
      }

      return {
        ...d,
        currentBalance: Math.round(balance),
        status,
        totalAmortized: Math.round(totalAmortized),
        paidMonths,
        paidInstallmentsCount: paidMonths,
      };
    });
  });

  readonly allDebts = this.debtsWithLiveBalance;

  /**
   * Deudas activas disponibles para amortizar en el selector de Gastos
   */
  readonly activeDebts = computed<Debt[]>(() => {
    return this.debtsWithLiveBalance().filter((d) => d.status === 'activa' && d.currentBalance > 0);
  });

  readonly selectedPerson = signal<DebtPersonFilter>('Todos');

  constructor() {
    this.loadDebts();
    this.setupRealtime();
  }

  setPerson(person: DebtPersonFilter): void {
    this.selectedPerson.set(person);
  }

  /**
   * Deudas filtradas según la persona seleccionada o 'Compartido' (Criterio 84)
   */
  readonly filteredDebts = computed(() => {
    const person = this.selectedPerson();
    const list = this.debtsWithLiveBalance();

    if (person === 'Todos') {
      return list;
    }
    return list.filter((d) => d.person === person || d.person === 'Compartido');
  });

  /**
   * Indicadores dinámicos superiores (Criterio 1.2)
   */
  readonly summaryKpis = computed(() => {
    const list = this.filteredDebts();

    let totalOriginal = 0;
    let totalDebt = 0;
    let monthlyPayment = 0;

    for (const d of list) {
      totalOriginal += d.originalAmount;
      totalDebt += d.currentBalance;
      monthlyPayment += d.monthlyPayment;
    }

    const paidPercentage =
      totalOriginal > 0
        ? ((totalOriginal - totalDebt) / totalOriginal) * 100
        : 0;

    return {
      totalDebt,
      monthlyPayment,
      paidPercentage: Math.max(0, paidPercentage),
      count: list.length,
    };
  });

  /**
   * Datos para el gráfico de líneas de proyección a 36 meses (Criterio 4.1)
   */
  readonly projectionChartData = computed(() => {
    const list = this.filteredDebts();
    const labels = generate36MonthLabels();

    const datasets = list.map((debt) => {
      const amort = calculateAmortization(debt);
      return {
        label: debt.name,
        data: amort.monthly36Series,
        borderColor: debt.color,
        backgroundColor: debt.color,
        tension: 0.2,
        pointRadius: 2,
        pointHoverRadius: 5,
        fill: false,
      };
    });

    return {
      labels,
      datasets,
    };
  });

  /**
   * Datos para el gráfico de barras horizontales de cuotas mensuales (Criterio 4.2)
   */
  readonly paymentsChartData = computed(() => {
    const list = this.filteredDebts();

    return {
      labels: list.map((d) => d.name),
      datasets: [
        {
          label: 'Cuota mensual',
          data: list.map((d) => d.monthlyPayment),
          backgroundColor: list.map((d) => d.color),
          borderRadius: 4,
          maxBarThickness: 24,
        },
      ],
    };
  });

  async loadDebts(): Promise<void> {
    // 1. Cargar primero de localStorage (con recuperación automática de v1 si v2 quedó vacío)
    if (typeof localStorage !== 'undefined') {
      const savedV2 = localStorage.getItem(STORAGE_KEY);
      const savedV1 = localStorage.getItem('expenses_home_debts_v1');
      let loadedFromLocal = false;

      if (savedV2) {
        try {
          const parsedV2 = JSON.parse(savedV2);
          if (Array.isArray(parsedV2) && parsedV2.length > 0) {
            this.debts.set(parsedV2);
            loadedFromLocal = true;
          }
        } catch {
          // JSON malformado
        }
      }

      // Si v2 estaba vacío o no existía, intentar recuperar de v1
      if (!loadedFromLocal && savedV1) {
        try {
          const parsedV1 = JSON.parse(savedV1);
          if (Array.isArray(parsedV1) && parsedV1.length > 0) {
            this.debts.set(parsedV1);
            this.persistLocal(parsedV1);
            loadedFromLocal = true;
          }
        } catch {
          // JSON malformado
        }
      }
    }

    // 2. Sincronizar desde Supabase si la tabla existe y tiene registros
    try {
      const { data, error } = await this.supabase.client
        .from('debts')
        .select('*')
        .order('created_at', { ascending: true });

      if (error) {
        console.warn('Supabase: No se pudieron cargar las deudas:', error.message);
        return;
      }

      // Solo sobreescribir si la base de datos realmente tiene registros guardados.
      // NUNCA sobreescribir con un arreglo vacío si la base de datos viene vacía.
      if (data && data.length > 0) {
        const mapped: Debt[] = data.map((item: Record<string, unknown>, idx: number) => ({
          id: String(item['id']),
          name: String(item['name']),
          person: item['person'] as Debt['person'],
          startDate: String(item['start_date'] || item['startDate']),
          originalAmount: Number(item['original_amount'] || item['originalAmount']),
          currentBalance: Number(item['current_balance'] || item['currentBalance']),
          monthlyPayment: Number(item['monthly_payment'] || item['monthlyPayment']),
          annualInterestRate: Number(
            item['annual_interest_rate'] || item['annualInterestRate'],
          ),
          totalMonths: item['total_months']
            ? Number(item['total_months'])
            : item['totalMonths']
              ? Number(item['totalMonths'])
              : undefined,
          color: (item['color'] as string | undefined) || DEBT_PALETTE[idx % DEBT_PALETTE.length],
          status: (item['status'] as DebtStatus | undefined) || 'activa',
          createdAt: item['created_at'] ? String(item['created_at']) : undefined,
        }));

        this.debts.set(mapped);
        this.persistLocal(mapped);
      }
    } catch (err: unknown) {
      console.warn('Error conectando a Supabase para deudas:', err);
    }
  }

  async addDebt(draft: DebtDraft): Promise<void> {
    this.lastLocalMutationTime = Date.now();
    const previous = this.debts();
    const color = DEBT_PALETTE[previous.length % DEBT_PALETTE.length];
    const tempId = generateDebtId();
    const newDebt: Debt = {
      ...draft,
      id: tempId,
      color,
      status: draft.status || 'activa',
    };

    const updated = [...previous, newDebt];
    this.debts.set(updated);
    this.saveDebtsToStorage(updated);

    try {
      const payload: Record<string, unknown> = {
        name: newDebt.name,
        person: newDebt.person,
        start_date: newDebt.startDate,
        original_amount: newDebt.originalAmount,
        current_balance: newDebt.currentBalance,
        monthly_payment: newDebt.monthlyPayment,
        annual_interest_rate: newDebt.annualInterestRate,
        color: newDebt.color,
        status: newDebt.status,
      };
      if (newDebt.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(newDebt.id)) {
        payload['id'] = newDebt.id;
      }
      if (newDebt.totalMonths != null) {
        payload['total_months'] = newDebt.totalMonths;
      }

      let { data, error } = await this.supabase.client
        .from('debts')
        .insert([payload])
        .select()
        .single();

      if (error && error.message.includes('total_months')) {
        delete payload['total_months'];
        const retry = await this.supabase.client
          .from('debts')
          .insert([payload])
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        console.error('Error insertando deuda en Supabase:', error.message);
        this.debts.set(previous);
        this.saveDebtsToStorage(previous);
        this.error.set(error.message);
        this.toastService.error(`Error guardando en la base de datos: ${error.message}`);
        return;
      } else if (data && data.id) {
        this.debts.update((list) =>
          list.map((d) => (d.id === tempId ? { ...d, id: String(data.id) } : d)),
        );
        this.saveDebtsToStorage(this.debts());
      }
      this.toastService.success('Deuda guardada exitosamente en la base de datos');
    } catch (err: unknown) {
      console.error('Error de red insertando deuda en Supabase:', err);
      const errorMessage = err instanceof Error ? err.message : 'Error de conexión';
      this.debts.set(previous);
      this.saveDebtsToStorage(previous);
      this.error.set(errorMessage);
      this.toastService.error(`Error guardando en la base de datos: ${errorMessage}`);
    }
  }

  async updateDebt(id: string, draft: DebtDraft): Promise<void> {
    this.lastLocalMutationTime = Date.now();
    const previous = this.debts();
    const oldDebt = previous.find((d) => d.id === id);
    const oldName = oldDebt?.name;
    const newName = draft.name;

    const updated = previous.map((d) => (d.id === id ? { ...d, ...draft } : d));
    this.debts.set(updated);
    this.saveDebtsToStorage(updated);

    try {
      const payload: Record<string, unknown> = {
        name: draft.name,
        person: draft.person,
        start_date: draft.startDate,
        original_amount: draft.originalAmount,
        current_balance: draft.currentBalance,
        monthly_payment: draft.monthlyPayment,
        annual_interest_rate: draft.annualInterestRate,
        status: draft.status || 'activa',
      };
      if (draft.totalMonths != null) {
        payload['total_months'] = draft.totalMonths;
      }

      let { error } = await this.supabase.client
        .from('debts')
        .update(payload)
        .eq('id', id);

      if (error && error.message.includes('total_months')) {
        delete payload['total_months'];
        const retry = await this.supabase.client
          .from('debts')
          .update(payload)
          .eq('id', id);
        error = retry.error;
      }

      if (error) {
        console.error('Error actualizando deuda en Supabase:', error.message);
        this.debts.set(previous);
        this.saveDebtsToStorage(previous);
        this.error.set(error.message);
        this.toastService.error(`Error actualizando en la base de datos: ${error.message}`);
        return;
      }

      // Cascada: Si el nombre cambió, actualizar todos los gastos asociados
      if (oldName && oldName !== newName) {
        await this.expensesService.renameCategory(oldName, newName);
      }
      this.toastService.success('Deuda actualizada correctamente');
    } catch (err: unknown) {
      console.error('Error de red actualizando deuda en Supabase:', err);
      const errorMessage = err instanceof Error ? err.message : 'Error de conexión';
      this.debts.set(previous);
      this.saveDebtsToStorage(previous);
      this.error.set(errorMessage);
      this.toastService.error(`Error actualizando en la base de datos: ${errorMessage}`);
    }
  }

  async toggleDebtStatus(id: string): Promise<void> {
    const debt = this.debts().find((d) => d.id === id);
    if (!debt) return;
    const nextStatus: DebtStatus = debt.status === 'saldada' ? 'activa' : 'saldada';
    await this.updateDebt(id, {
      name: debt.name,
      person: debt.person,
      startDate: debt.startDate,
      originalAmount: debt.originalAmount,
      currentBalance: nextStatus === 'saldada' ? 0 : (debt.currentBalance || debt.originalAmount),
      monthlyPayment: debt.monthlyPayment,
      annualInterestRate: debt.annualInterestRate,
      totalMonths: debt.totalMonths,
      status: nextStatus,
    });
  }

  async deleteDebt(id: string): Promise<void> {
    this.lastLocalMutationTime = Date.now();
    const previous = this.debts();
    const existing = previous.find((d) => d.id === id);
    const updated = previous.filter((d) => d.id !== id);
    this.debts.set(updated);
    this.saveDebtsToStorage(updated);

    if (existing) {
      const backupDraft: DebtDraft = {
        name: existing.name,
        person: existing.person,
        startDate: existing.startDate,
        originalAmount: existing.originalAmount,
        currentBalance: existing.currentBalance,
        monthlyPayment: existing.monthlyPayment,
        annualInterestRate: existing.annualInterestRate,
        totalMonths: existing.totalMonths,
        status: existing.status,
      };
      this.toastService.success('Deuda eliminada', {
        label: 'Deshacer',
        onClick: () => {
          this.addDebt(backupDraft);
        },
      });
    }

    try {
      const { error } = await this.supabase.client.from('debts').delete().eq('id', id);
      if (error) {
        console.error('Error eliminando deuda en Supabase:', error.message);
        this.debts.set(previous);
        this.saveDebtsToStorage(previous);
        this.error.set(error.message);
        this.toastService.error(`Error eliminando en la base de datos: ${error.message}`);
      }
    } catch (err: unknown) {
      console.error('Error de red eliminando deuda en Supabase:', err);
      const errorMessage = err instanceof Error ? err.message : 'Error de conexión';
      this.debts.set(previous);
      this.saveDebtsToStorage(previous);
      this.error.set(errorMessage);
      this.toastService.error(`Error eliminando en la base de datos: ${errorMessage}`);
    }
  }

  /**
   * Criterio 48 / 82:
   * Aplica un abono adicional a capital, registra automáticamente el egreso en Gastos Diarios
   * vinculando la categoría exacta de la deuda para descontar el saldo pendiente en tiempo real.
   */
  async applyPrepayment(draft: PrepaymentDraft): Promise<void> {
    const previous = this.debts();
    const debt = this.debtsWithLiveBalance().find((d) => d.id === draft.debtId);
    if (!debt || draft.amount <= 0) return;

    try {
      if (draft.paymentMethod === 'tc') {
        const cardId = draft.cardId || 'tc-compartida';
        await this.tcService.addTcExpense({
          date: draft.date,
          person: debt.person,
          category: debt.name,
          description: `[Deuda: ${debt.name}] Abono a capital`,
          amount: draft.amount,
          cardId,
        });
        this.toastService.success('Abono a capital aplicado con cargo a TC');
        return;
      }

      // Registrar egreso automático en Gastos Diarios con la categoría exacta de la deuda
      await this.expensesService.addExpense({
        date: draft.date,
        person: debt.person,
        category: debt.name,
        description: `Abono a capital: ${debt.name}`,
        amount: draft.amount,
      });
      this.toastService.success('Abono a capital aplicado exitosamente');
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Error de conexión';
      this.debts.set(previous);
      this.saveDebtsToStorage(previous);
      this.error.set(errorMessage);
      this.toastService.error(`Error en crédito: ${errorMessage}`);
    }
  }

  async addPrepayment(draft: PrepaymentDraft): Promise<void> {
    return this.applyPrepayment(draft);
  }

  private saveDebtsToStorage(debts: Debt[]): void {
    this.persistLocal(debts);
  }

  private persistLocal(debts: Debt[]): void {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(debts));
      } catch {
        // Quota exceeded
      }
    }
  }

  private setupRealtime(): void {
    const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
    if (proc?.env?.['NODE_ENV'] === 'test' || proc?.env?.['VITEST']) {
      return;
    }

    if (this.realtimeChannel) {
      return;
    }

    try {
      this.realtimeChannel = this.supabase.client
        .channel('public:debts')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'debts' },
          (payload: { eventType?: string; new?: Record<string, unknown>; old?: Record<string, unknown> }) => {
            if (Date.now() - this.lastLocalMutationTime < 2500) {
              return;
            }
            this.loadDebts();
            if (payload?.eventType === 'INSERT' && payload?.new) {
              this.pushNotificationService.notifyIncomingDebt(payload.new as Parameters<PushNotificationService['notifyIncomingDebt']>[0]);
            } else if (payload?.eventType === 'DELETE' && payload?.old) {
              this.pushNotificationService.notifyIncomingDebtDeleted(payload.old as Parameters<PushNotificationService['notifyIncomingDebtDeleted']>[0]);
            }
          },
        )
        .subscribe();

      this.destroyRef.onDestroy(() => {
        if (this.realtimeChannel) {
          void this.supabase.client.removeChannel(this.realtimeChannel);
          this.realtimeChannel = null;
        }
      });
    } catch {
      // Realtime no disponible
    }
  }
}
