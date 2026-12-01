import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../core/services/toast.service';
import { IncomesService } from './incomes.service';

describe('IncomesService', () => {
  let service: IncomesService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(IncomesService);
  });

  it('defaults to current year and current month', () => {
    const now = new Date();
    expect(service.year()).toBe(now.getFullYear());
    expect(service.month()).toBe(now.getMonth() + 1);
  });

  it('filters by month correctly', () => {
    service.addIncome({
      date: '2026-08-15',
      person: 'Benny',
      source: 'Otros',
      description: 'Ingreso agosto',
      amount: 100_000,
    });
    service.addIncome({
      date: '2026-09-30',
      person: 'Charlie',
      source: 'Salario',
      description: 'Salario septiembre',
      amount: 2_000_000,
    });
    service.addIncome({
      date: '2026-10-01',
      person: 'Benny',
      source: 'Salario',
      description: 'Salario octubre',
      amount: 3_500_000,
    });

    service.setMonth(10);
    expect(service.filteredIncomes().length).toBe(1);
    expect(service.filteredIncomes()[0].description).toBe('Salario octubre');
    expect(service.totals().total).toBe(3_500_000);

    service.setMonth(9);
    expect(service.filteredIncomes().length).toBe(1);
    expect(service.filteredIncomes()[0].description).toBe('Salario septiembre');
    expect(service.totals().total).toBe(2_000_000);

    service.setMonth('Todos');
    expect(service.filteredIncomes().length).toBe(3);
    expect(service.totals().total).toBe(5_600_000);
  });

  describe('with "Todos" month filter', () => {
    beforeEach(() => {
      service.setYear(2026);
      service.setMonth('Todos');
    });

    it('starts with an empty list of incomes (0 records)', () => {
      expect(service.filteredIncomes().length).toBe(0);
    });

    it('adds an income for Benny and reflects it in totals and monthly series', () => {
      service.addIncome({
        date: '2026-03-15',
        person: 'Benny',
        source: 'Salario',
        description: 'Salario marzo',
        amount: 3_500_000,
      });

      expect(service.filteredIncomes().length).toBe(1);
      expect(service.totals().benny).toBe(3_500_000);
      expect(service.totals().charlie).toBe(0);
      expect(service.totals().total).toBe(3_500_000);
      expect(service.monthlySeries().benny[2]).toBe(3_500_000);
    });

    it('adds an income for Charlie and updates Charlie totals', () => {
      service.addIncome({
        date: '2026-03-20',
        person: 'Charlie',
        source: 'Arriendo',
        description: 'Arriendo marzo',
        amount: 700_000,
      });

      expect(service.totals().charlie).toBe(700_000);
      expect(service.monthlySeries().charlie[2]).toBe(700_000);
    });

    it('filters by person correctly', () => {
      service.addIncome({
        date: '2026-04-01',
        person: 'Benny',
        source: 'Salario',
        description: 'Salario',
        amount: 1_000_000,
      });
      service.addIncome({
        date: '2026-04-02',
        person: 'Charlie',
        source: 'Bono',
        description: 'Bono',
        amount: 500_000,
      });

      service.setPerson('Benny');
      expect(service.filteredIncomes().length).toBe(1);
      expect(service.filteredIncomes()[0].person).toBe('Benny');

      service.setPerson('Charlie');
      expect(service.filteredIncomes().length).toBe(1);
      expect(service.filteredIncomes()[0].person).toBe('Charlie');

      service.setPerson('Todos');
      expect(service.filteredIncomes().length).toBe(2);
    });

    it('adds, updates and deletes an income', () => {
      service.addIncome({
        date: '2026-07-15',
        person: 'Benny',
        source: 'Otros',
        description: 'Test income',
        amount: 100_000,
      });
      expect(service.filteredIncomes().length).toBe(1);

      const created = service.filteredIncomes()[0];
      service.updateIncome(created.id, { ...created, amount: 200_000 });
      expect(service.filteredIncomes().find((i) => i.id === created.id)?.amount).toBe(200_000);

      service.deleteIncome(created.id);
      expect(service.filteredIncomes().length).toBe(0);
    });
  });

  describe('optimistic rollback and immutable ID reconciliation (REQ-UX-01)', () => {
    it('reconciles tempId immutably when addIncome succeeds', async () => {
      const supabase = TestBed.inject(SupabaseService);
      const originalClient = supabase.client;
      let capturedOptimisticRef: unknown = null;

      (supabase as unknown as { client: unknown }).client = {
        from: () => ({
          insert: () => ({
            select: () => ({
              single: () => {
                capturedOptimisticRef = service.allIncomes()[0];
                return Promise.resolve({ data: { id: 'db-inc-777' }, error: null });
              },
            }),
          }),
        }),
      };

      try {
        await service.addIncome({
          date: '2026-07-15',
          person: 'Benny',
          source: 'Salario',
          description: 'Salario quincena',
          amount: 2_500_000,
        });

        expect(service.allIncomes().length).toBe(1);
        expect(service.allIncomes()[0].id).toBe('db-inc-777');
        expect(service.allIncomes()[0]).not.toBe(capturedOptimisticRef);
        expect((capturedOptimisticRef as { id: string }).id).not.toBe('db-inc-777');
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });

    it('rolls back addIncome and calls toastService.error on Supabase error or network rejection', async () => {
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
        await service.addIncome({
          date: '2026-07-15',
          person: 'Benny',
          source: 'Salario',
          description: 'Fallo DB',
          amount: 1_500_000,
        });

        expect(service.allIncomes().length).toBe(0);
        expect(service.error()).toBe('Database error');
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Database error'));

        await service.addIncome({
          date: '2026-07-16',
          person: 'Charlie',
          source: 'Bono',
          description: 'Fallo Red',
          amount: 900_000,
        });

        expect(service.allIncomes().length).toBe(0);
        expect(service.error()).toBe('Network error');
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Network error'));
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });

    it('rolls back updateIncome and deleteIncome on Supabase error or network rejection', async () => {
      await service.addIncome({
        date: '2026-07-20',
        person: 'Benny',
        source: 'Salario',
        description: 'Ingreso base',
        amount: 3_000_000,
      });
      const existing = service.allIncomes()[0];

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
        await service.updateIncome(existing.id, {
          ...existing,
          description: 'Modificado fallido 1',
          amount: 4_000_000,
        });
        expect(service.allIncomes()[0].description).toBe('Ingreso base');
        expect(service.allIncomes()[0].amount).toBe(3_000_000);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('RLS update error'));

        await service.updateIncome(existing.id, {
          ...existing,
          description: 'Modificado fallido 2',
          amount: 5_000_000,
        });
        expect(service.allIncomes()[0].description).toBe('Ingreso base');
        expect(service.allIncomes()[0].amount).toBe(3_000_000);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Network update error'));

        await service.deleteIncome(existing.id);
        expect(service.allIncomes().length).toBe(1);
        expect(service.allIncomes()[0].id).toBe(existing.id);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('RLS delete error'));

        await service.deleteIncome(existing.id);
        expect(service.allIncomes().length).toBe(1);
        expect(service.allIncomes()[0].id).toBe(existing.id);
        expect(errorToastSpy).toHaveBeenCalledWith(expect.stringContaining('Network delete error'));
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });
  });
});
