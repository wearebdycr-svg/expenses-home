import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { RemoteConfigService } from '../../../core/services/remote-config.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../core/services/toast.service';
import { DebtsService } from '../../deudas/data/debts.service';
import { FixedExpensesService } from '../../gastos-fijos/data/fixed-expenses.service';
import { IncomesService } from '../../ingresos/data/incomes.service';
import { ProjectsService } from '../../proyectos/data/projects.service';
import { TcService } from '../../tc-compartida/data/tc.service';
import { ExpensesService } from './expenses.service';

describe('ExpensesService', () => {
  let service: ExpensesService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ExpensesService);
  });

  it('defaults to current year and current month', () => {
    const now = new Date();
    expect(service.year()).toBe(now.getFullYear());
    expect(service.month()).toBe(now.getMonth() + 1);
  });

  describe('with July 2026 filter', () => {
    beforeEach(() => {
      service.setYear(2026);
      service.setMonth(7);
    });

    it('starts with an empty list of expenses (0 records)', () => {
    expect(service.filteredExpenses().length).toBe(0);
    expect(service.totalPeriod()).toBe(0);
    expect(service.transactionCount()).toBe(0);
  });

  it('adds an expense and updates totalPeriod and transactionCount', () => {
    service.addExpense({
      date: '2026-07-28',
      person: 'Compartido',
      category: 'Mercado',
      description: 'Supermercado',
      amount: 161_657,
    });

    expect(service.transactionCount()).toBe(1);
    expect(service.totalPeriod()).toBe(161_657);
    expect(service.filteredExpenses()[0].description).toBe('Supermercado');
  });

  it('calculates category breakdown percentages properly', () => {
    service.addExpense({
      date: '2026-07-05',
      person: 'Compartido',
      category: 'Hogar',
      description: 'Arriendo',
      amount: 1_800_000,
    });
    service.addExpense({
      date: '2026-07-10',
      person: 'Benny',
      category: 'Mercado',
      description: 'Mercado',
      amount: 200_000,
    });

    const breakdown = service.categoryBreakdown();
    expect(breakdown.length).toBe(2);
    expect(breakdown[0].category).toBe('Hogar');
    expect(breakdown[0].amount).toBe(1_800_000);
    expect(breakdown[0].percentage).toBe(90);
    expect(breakdown[1].category).toBe('Mercado');
    expect(breakdown[1].percentage).toBe(10);
  });

  it('calculates daily series for stacked bar chart', () => {
    service.addExpense({
      date: '2026-07-09',
      person: 'Charlie',
      category: 'Entretenimiento/salidas',
      description: 'Sushi',
      amount: 90_000,
    });

    const series = service.dailySeries();
    // Index 8 is Day 9
    expect(series.charlie[8]).toBe(90_000);
    expect(series.benny[8]).toBe(0);
    expect(series.compartido[8]).toBe(0);
    expect(series.total[8]).toBe(90_000);
  });

  it('updates and deletes an expense', () => {
    service.addExpense({
      date: '2026-07-25',
      person: 'Benny',
      category: 'Entretenimiento/salidas',
      description: 'Cine',
      amount: 28_216,
    });

    const created = service.filteredExpenses()[0];
    service.updateExpense(created.id, { ...created, amount: 35_000 });
    expect(service.filteredExpenses().find((e) => e.id === created.id)?.amount).toBe(35_000);

    service.deleteExpense(created.id);
    expect(service.filteredExpenses().length).toBe(0);
  });
});

  it('filters out person="Compartido" rows during loadExpenses without client-side migration writes', async () => {
    const supabase = TestBed.inject(SupabaseService);
    const tcInsertSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    const expensesDeleteSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ data: null, error: null }),
    });

    const originalClient = supabase.client;
    (supabase as unknown as { client: unknown }).client = {
      from: (table: string) => {
        if (table === 'expenses') {
          return {
            select: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: 'exp-1',
                    date: '2026-07-10',
                    person: 'Benny',
                    category: 'Mercado',
                    description: 'Compra local',
                    amount: 120_000,
                    currency: 'COP',
                  },
                  {
                    id: 'exp-shared-1',
                    date: '2026-07-11',
                    person: 'Compartido',
                    category: 'Hogar',
                    description: 'Gasto histórico compartido',
                    amount: 350_000,
                    currency: 'COP',
                  },
                ],
                error: null,
              }),
            }),
            delete: expensesDeleteSpy,
          };
        }
        if (table === 'tc_expenses') {
          return {
            insert: tcInsertSpy,
          };
        }
        return {};
      },
    };

    try {
      await service.loadExpenses();

      expect(service.allExpenses().length).toBe(1);
      expect(service.allExpenses()[0].id).toBe('exp-1');
      expect(service.allExpenses()[0].person).toBe('Benny');
      expect(tcInsertSpy).not.toHaveBeenCalled();
      expect(expensesDeleteSpy).not.toHaveBeenCalled();
    } finally {
      (supabase as unknown as { client: unknown }).client = originalClient;
    }
  });

  it('removes realtime channel when DestroyRef is destroyed', () => {
    const supabase = TestBed.inject(SupabaseService);
    const fakeChannel = {
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    } as unknown as ReturnType<SupabaseService['client']['channel']>;

    const channelSpy = vi.fn().mockReturnValue(fakeChannel);
    const removeChannelSpy = vi.fn().mockResolvedValue('ok');

    const originalClient = supabase.client;
    (supabase as unknown as { client: unknown }).client = {
      channel: channelSpy,
      removeChannel: removeChannelSpy,
    };

    const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
    const prevNodeEnv = proc?.env?.['NODE_ENV'];
    const prevVitest = proc?.env?.['VITEST'];
    if (proc?.env) {
      delete proc.env['NODE_ENV'];
      delete proc.env['VITEST'];
    }

    try {
      (service as unknown as { setupRealtime: () => void }).setupRealtime();
      // Calling a second time must be a no-op due to duplicate guard
      (service as unknown as { setupRealtime: () => void }).setupRealtime();
      expect(channelSpy).toHaveBeenCalledTimes(1);

      TestBed.resetTestingModule();
      expect(removeChannelSpy).toHaveBeenCalledWith(fakeChannel);
    } finally {
      if (proc?.env) {
        if (prevNodeEnv !== undefined) proc.env['NODE_ENV'] = prevNodeEnv;
        if (prevVitest !== undefined) proc.env['VITEST'] = prevVitest;
      }
      (supabase as unknown as { client: unknown }).client = originalClient;
    }
  });

  it('removes realtime channels across all 7 realtime services when DestroyRef is destroyed', () => {
    const supabase = TestBed.inject(SupabaseService);
    const incomesService = TestBed.inject(IncomesService);
    const tcService = TestBed.inject(TcService);
    const debtsService = TestBed.inject(DebtsService);
    const projectsService = TestBed.inject(ProjectsService);
    const fixedExpensesService = TestBed.inject(FixedExpensesService);
    const remoteConfigService = TestBed.inject(RemoteConfigService);

    const createdChannels: unknown[] = [];
    const channelSpy = vi.fn().mockImplementation((name: string) => {
      const ch = {
        name,
        on: vi.fn().mockReturnThis(),
        subscribe: vi.fn().mockReturnThis(),
      };
      createdChannels.push(ch);
      return ch;
    });
    const removeChannelSpy = vi.fn().mockResolvedValue('ok');

    const originalClient = supabase.client;
    (supabase as unknown as { client: unknown }).client = {
      channel: channelSpy,
      removeChannel: removeChannelSpy,
    };

    const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
    const prevNodeEnv = proc?.env?.['NODE_ENV'];
    const prevVitest = proc?.env?.['VITEST'];
    if (proc?.env) {
      delete proc.env['NODE_ENV'];
      delete proc.env['VITEST'];
    }

    try {
      const allServices = [
        service,
        incomesService,
        tcService,
        debtsService,
        projectsService,
        fixedExpensesService,
        remoteConfigService,
      ];

      for (const svc of allServices) {
        (svc as unknown as { setupRealtime: () => void }).setupRealtime();
        // Verify anti-duplication guard on second call
        (svc as unknown as { setupRealtime: () => void }).setupRealtime();
      }

      // 5 single-channel services + 2 dual-channel services (TcService, ProjectsService) = 9 channels
      expect(channelSpy).toHaveBeenCalledTimes(9);

      TestBed.resetTestingModule();
      expect(removeChannelSpy).toHaveBeenCalledTimes(9);
      for (const ch of createdChannels) {
        expect(removeChannelSpy).toHaveBeenCalledWith(ch);
      }
    } finally {
      if (proc?.env) {
        if (prevNodeEnv !== undefined) proc.env['NODE_ENV'] = prevNodeEnv;
        if (prevVitest !== undefined) proc.env['VITEST'] = prevVitest;
      }
      (supabase as unknown as { client: unknown }).client = originalClient;
    }
  });

  describe('optimistic rollback and immutable ID reconciliation (REQ-UX-01)', () => {
    it('reconciles tempId immutably when addExpense succeeds', async () => {
      const supabase = TestBed.inject(SupabaseService);
      const originalClient = supabase.client;
      let capturedOptimisticRef: unknown = null;

      (supabase as unknown as { client: unknown }).client = {
        from: () => ({
          insert: () => ({
            select: () => ({
              single: () => {
                capturedOptimisticRef = service.allExpenses()[0];
                return Promise.resolve({ data: { id: 'db-exp-999' }, error: null });
              },
            }),
          }),
        }),
      };

      try {
        await service.addExpense({
          date: '2026-07-15',
          person: 'Benny',
          category: 'Mercado',
          description: 'Frutas',
          amount: 50_000,
        });

        expect(service.allExpenses().length).toBe(1);
        expect(service.allExpenses()[0].id).toBe('db-exp-999');
        expect(service.allExpenses()[0]).not.toBe(capturedOptimisticRef);
        expect((capturedOptimisticRef as { id: string }).id).not.toBe('db-exp-999');
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });

    it('rolls back addExpense and calls toastService.error on Supabase error or network rejection', async () => {
      const supabase = TestBed.inject(SupabaseService);
      const toastService = TestBed.inject(ToastService);
      const errorToastSpy = vi.spyOn(toastService, 'error');
      const originalClient = supabase.client;

      const singleSpy = vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { message: 'Database error' } })
        .mockRejectedValueOnce(new Error('Network error'));

      (supabase as unknown as { client: unknown }).client = {
        from: () => ({
          insert: () => ({
            select: () => ({
              single: singleSpy,
            }),
          }),
        }),
      };

      try {
        await service.addExpense({
          date: '2026-07-15',
          person: 'Benny',
          category: 'Mercado',
          description: 'Fallo DB',
          amount: 45_000,
        });

        expect(service.allExpenses().length).toBe(0);
        expect(service.error()).toBe('Database error');
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Database error'));

        await service.addExpense({
          date: '2026-07-16',
          person: 'Charlie',
          category: 'Hogar',
          description: 'Fallo Red',
          amount: 80_000,
        });

        expect(service.allExpenses().length).toBe(0);
        expect(service.error()).toBe('Network error');
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Network error'));
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });

    it('rolls back updateExpense and deleteExpense on Supabase error or network rejection', async () => {
      await service.addExpense({
        date: '2026-07-20',
        person: 'Benny',
        category: 'Mercado',
        description: 'Gasto base',
        amount: 100_000,
      });
      const existing = service.allExpenses()[0];

      const supabase = TestBed.inject(SupabaseService);
      const toastService = TestBed.inject(ToastService);
      const errorToastSpy = vi.spyOn(toastService, 'error');
      const originalClient = supabase.client;

      const updateEqSpy = vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { message: 'RLS update error' } })
        .mockRejectedValueOnce(new Error('Network update error'));

      const deleteEqSpy = vi
        .fn()
        .mockResolvedValueOnce({ data: null, error: { message: 'RLS delete error' } })
        .mockRejectedValueOnce(new Error('Network delete error'));

      (supabase as unknown as { client: unknown }).client = {
        from: () => ({
          update: () => ({ eq: updateEqSpy }),
          delete: () => ({ eq: deleteEqSpy }),
        }),
      };

      try {
        await service.updateExpense(existing.id, {
          ...existing,
          description: 'Modificado fallido 1',
          amount: 250_000,
        });
        expect(service.allExpenses()[0].description).toBe('Gasto base');
        expect(service.allExpenses()[0].amount).toBe(100_000);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('RLS update error'));

        await service.updateExpense(existing.id, {
          ...existing,
          description: 'Modificado fallido 2',
          amount: 300_000,
        });
        expect(service.allExpenses()[0].description).toBe('Gasto base');
        expect(service.allExpenses()[0].amount).toBe(100_000);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Network update error'));

        await service.deleteExpense(existing.id);
        expect(service.allExpenses().length).toBe(1);
        expect(service.allExpenses()[0].id).toBe(existing.id);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('RLS delete error'));

        await service.deleteExpense(existing.id);
        expect(service.allExpenses().length).toBe(1);
        expect(service.allExpenses()[0].id).toBe(existing.id);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Network delete error'));
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });
  });
});
