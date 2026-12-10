import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { Expense } from '../../data/expense.model';
import { ExpenseFormModal } from './expense-form-modal';
import { DebtsService } from '../../../deudas/data/debts.service';
import { ProjectsService } from '../../../proyectos/data/projects.service';
import { TcService } from '../../../tc-compartida/data/tc.service';
import { ExpensesService } from '../../data/expenses.service';
import { FixedExpensesService } from '../../../gastos-fijos/data/fixed-expenses.service';

describe('ExpenseFormModal', () => {
  let fixture: ComponentFixture<ExpenseFormModal>;
  let component: ExpenseFormModal;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ExpenseFormModal] }).compileComponents();
    fixture = TestBed.createComponent(ExpenseFormModal);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('defaults to "Nuevo Gasto" with empty person and Mercado preselected', () => {
    expect(fixture.nativeElement.querySelector('.modal-title').textContent).toContain('Nuevo Gasto');
    expect(component['person']()).toBe('');
    expect(component['category']()).toBe('Mercado');
    expect(component['description']()).toBe('');
    expect(component['amount']()).toBe('');
  });

  it('preloads "Editar Gasto" with existing expense data', async () => {
    const existing: Expense = {
      id: 'exp-100',
      date: '2026-07-28',
      person: 'Compartido',
      category: 'Mercado',
      description: 'Supermercado',
      amount: 161_657,
    };
    fixture.componentRef.setInput('expense', existing);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.nativeElement.querySelector('.modal-title').textContent).toContain('Editar Gasto');
    expect(component['date']()).toBe('2026-07-28');
    expect(component['person']()).toBe('Compartido');
    expect(component['category']()).toBe('Mercado');
    expect(component['description']()).toBe('Supermercado');
    expect(component['amount']()).toBe('161.657');
  });

  it('blocks submit and shows errors if required fields are missing', () => {
    const spy = vi.fn();
    component.save.subscribe(spy);

    // Missing person, description, amount
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    expect(spy).not.toHaveBeenCalled();
    expect(component['hasErrors']()).toBe(true);
    expect(component['errors']()['person']).toBe('Debes seleccionar la persona');
    expect(component['errors']()['description']).toBe('La descripción es obligatoria');
    expect(component['errors']()['amount']).toBe('El monto debe ser mayor a 0');

    // Missing amount
    component['person'].set('Benny');
    component['description'].set('Test');
    component['amount'].set('');
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('emits save with the valid payload', () => {
    const spy = vi.fn();
    component.save.subscribe(spy);

    component['person'].set('Benny');
    component['description'].set('Supermercado');
    component['amount'].set('161657');
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));

    expect(spy).toHaveBeenCalledWith({
      date: component['date'](),
      person: 'Benny',
      category: 'Mercado',
      description: 'Supermercado',
      amount: 161_657,
      currency: 'COP',
      amountUsd: undefined,
      exchangeRate: undefined,
    });
  });

  it('includes active debts dynamically in category options and detects overdraft', () => {
    const debtsService = TestBed.inject(DebtsService);
    debtsService.debts.set([
      {
        id: 'debt-test',
        name: 'Préstamo Auto',
        person: 'Benny',
        startDate: '2026-09-01',
        originalAmount: 10_000_000,
        currentBalance: 5_000_000,
        monthlyPayment: 500_000,
        annualInterestRate: 10,
        color: '#3b82f6',
        status: 'activa',
      },
    ]);

    const options = component['categoryOptions']();
    const debtOption = options.find((o) => o.value === 'Préstamo Auto');
    expect(debtOption).toBeDefined();
    expect(debtOption?.label).toBe('Deuda: Préstamo Auto');

    // Select the debt
    component['category'].set('Préstamo Auto');
    expect(component['selectedDebt']()?.name).toBe('Préstamo Auto');

    // Amount below balance: no overdraft
    component['amount'].set('3000000');
    expect(component['isOverdraft']()).toBe(false);

    // Amount above balance: overdraft detected
    component['amount'].set('6000000');
    expect(component['isOverdraft']()).toBe(true);
  });

  it('registers shared TC expense directly in tc_expenses when person is Compartido', () => {
    const tcService = TestBed.inject(TcService);
    const tcSpy = vi.spyOn(tcService, 'addTcExpense');
    const cancelSpy = vi.fn();
    component.cancel.subscribe(cancelSpy);

    component['person'].set('Compartido');
    component['category'].set('TC-compartida');
    component['description'].set('Mercado compartido');
    component['amount'].set('80000');

    component['onSubmit']();

    expect(tcSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        cardId: 'tc-compartida',
        person: 'Compartido',
        amount: 80_000,
        description: 'Mercado compartido',
      }),
    );
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('registers shared TC expense directly in tc_expenses when person is Compartido even with standard category like Mercado', () => {
    const tcService = TestBed.inject(TcService);
    const tcSpy = vi.spyOn(tcService, 'addTcExpense');
    const cancelSpy = vi.fn();
    const saveSpy = vi.fn();
    component.cancel.subscribe(cancelSpy);
    component.save.subscribe(saveSpy);

    component['person'].set('Compartido');
    component['category'].set('Mercado');
    component['description'].set('Compra masa de maíz olimpica');
    component['amount'].set('18161');

    component['onSubmit']();

    expect(tcSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        cardId: 'tc-compartida',
        person: 'Compartido',
        category: 'Mercado',
        amount: 18_161,
        description: 'Compra masa de maíz olimpica',
      }),
    );
    expect(cancelSpy).toHaveBeenCalled();
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('removes from expenses and adds to tc_expenses when editing an existing expense and setting person to Compartido', () => {
    const tcService = TestBed.inject(TcService);
    const expensesService = TestBed.inject(ExpensesService);
    const tcSpy = vi.spyOn(tcService, 'addTcExpense');
    const deleteSpy = vi.spyOn(expensesService, 'deleteExpense');
    const cancelSpy = vi.fn();
    component.cancel.subscribe(cancelSpy);

    fixture.componentRef.setInput('expense', {
      id: 'exp-123',
      date: '2026-10-05',
      person: 'Charlie',
      category: 'Mercado',
      description: 'Gasto anterior',
      amount: 50000,
    });
    fixture.detectChanges();

    component['person'].set('Compartido');
    component['category'].set('Mercado');
    component['description'].set('Ahora compartido');
    component['amount'].set('50000');

    component['onSubmit']();

    expect(tcSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        cardId: 'tc-compartida',
        person: 'Compartido',
        category: 'Mercado',
        amount: 50_000,
        description: 'Ahora compartido',
      }),
    );
    expect(deleteSpy).toHaveBeenCalledWith('exp-123');
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('emits normal save (abono that discounts debt) when person is Benny or Charlie for TC-compartida', () => {
    const saveSpy = vi.fn();
    component.save.subscribe(saveSpy);

    component['person'].set('Benny');
    component['category'].set('TC-compartida');
    component['description'].set('Pago cuota TC');
    component['amount'].set('250000');

    component['onSubmit']();

    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        person: 'Benny',
        category: 'TC-compartida',
        amount: 250_000,
        description: 'Pago cuota TC',
      }),
    );
  });

  it('triggers personal-tc-prompt for personal cards and handles Gasto vs Abono', () => {
    const tcService = TestBed.inject(TcService);
    const tcSpy = vi.spyOn(tcService, 'addTcExpense');
    const saveSpy = vi.fn();
    component.save.subscribe(saveSpy);

    component['person'].set('Charlie');
    component['category'].set('TC: TC Nu Charlie');
    component['description'].set('Pago o compra');
    component['amount'].set('120000');

    component['onSubmit']();

    expect(component['confirmationType']()).toBe('personal-tc-prompt');

    // Case 1: Cancel/Correct
    component['cancelConfirmation']();
    expect(component['confirmationType']()).toBe('none');
    expect(tcSpy).not.toHaveBeenCalled();
    expect(saveSpy).not.toHaveBeenCalled();

    // Re-trigger
    component['onSubmit']();
    expect(component['confirmationType']()).toBe('personal-tc-prompt');

    // Case 2: Register as Gasto (consumo)
    component['confirmPersonalTcMovement']('expense');
    expect(tcSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        cardId: 'tc-nu-charlie',
        amount: 120_000,
      }),
    );
  });

  it('supports USD mode with real-time TRM conversion in Gastos Diarios', () => {
    const saveSpy = vi.fn();
    component.save.subscribe(saveSpy);

    component['setCurrency']('USD');
    component['person'].set('Charlie');
    component['category'].set('Viajes');
    component['description'].set('Hotel San Juan');
    component['amountUsd'].set('100');
    component['customTrm'].set('3155');

    expect(component['calculatedCopAmount']()).toBe(315_500);

    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));

    expect(saveSpy).toHaveBeenCalledWith({
      date: component['date'](),
      person: 'Charlie',
      category: 'Viajes',
      description: 'Hotel San Juan',
      amount: 315_500,
      currency: 'USD',
      amountUsd: 100,
      exchangeRate: 3155,
    });
  });

  it('groups habitual categories under "Gastos Habituales" with subcategories', () => {
    // 1. Verify main categories contains "Gastos Habituales"
    const mainOptions = component['mainCategoryOptions']();
    expect(mainOptions.some((o) => o.value === 'Gastos Habituales')).toBe(true);
    expect(component['mainCategory']()).toBe('Gastos Habituales');
    expect(component['subCategory']()).toBe('Mercado');
    expect(component['hasSubcategories']()).toBe(true);

    // 2. Verify subcategories for Gastos Habituales contain Transporte, Mercado, etc.
    const subOptions = component['subCategoryOptions']();
    expect(subOptions.some((o) => o.value === 'Transporte')).toBe(true);
    expect(subOptions.some((o) => o.value === 'Mercado')).toBe(true);
    expect(subOptions.some((o) => o.value === 'Restaurantes/domicilios')).toBe(true);

    // 3. Changing subcategory updates category
    component['onSubCategoryChange']('Transporte');
    expect(component['subCategory']()).toBe('Transporte');
    expect(component['category']()).toBe('Transporte');
  });

  it('correctly maps existing habitual expense category to "Gastos Habituales" group upon edit', async () => {
    const existing: Expense = {
      id: 'exp-200',
      date: '2026-08-15',
      person: 'Benny',
      category: 'Transporte',
      description: 'Gasolina',
      amount: 50_000,
    };
    fixture.componentRef.setInput('expense', existing);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component['mainCategory']()).toBe('Gastos Habituales');
    expect(component['subCategory']()).toBe('Transporte');
    expect(component['category']()).toBe('Transporte');
  });

  it('allows registering a habitual expense paid with a TC to discount its credit and record in TC', () => {
    const tcService = TestBed.inject(TcService);
    const tcSpy = vi.spyOn(tcService, 'addTcExpense');
    const cancelSpy = vi.fn();
    component.cancel.subscribe(cancelSpy);

    component['person'].set('Benny');
    component['category'].set('Mercado');
    component['description'].set('Mercado en Carulla');
    component['amount'].set('200000');

    // Seleccionar destino TC
    component['onPaymentDestinationChange']('tc');
    component['selectedTcCardId'].set('tc-compartida');

    component['onSubmit']();

    expect(tcSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        cardId: 'tc-compartida',
        person: 'Benny',
        category: 'Mercado',
        amount: 200_000,
        description: 'Mercado en Carulla',
      }),
    );
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('allows registering a habitual expense linked to a Debt to amortize it', () => {
    const debtsService = TestBed.inject(DebtsService);
    debtsService.debts.set([
      {
        id: 'debt-hipoteca',
        name: 'Hipoteca',
        person: 'Compartido',
        startDate: '2026-01-01',
        originalAmount: 50_000_000,
        currentBalance: 30_000_000,
        monthlyPayment: 500_000,
        annualInterestRate: 8,
        color: '#10b981',
        status: 'activa',
      },
    ]);

    const saveSpy = vi.fn();
    component.save.subscribe(saveSpy);

    component['person'].set('Charlie');
    component['category'].set('Servicios públicos');
    component['description'].set('Abono extraordinario');
    component['amount'].set('500000');

    // Seleccionar destino Deuda
    component['onPaymentDestinationChange']('deuda');
    component['selectedDebtId'].set('debt-hipoteca');

    component['onSubmit']();

    expect(saveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        person: 'Charlie',
        category: 'Servicios públicos',
        amount: 500_000,
        description: 'Abono extraordinario [Deuda: Hipoteca]',
      }),
    );
  });

  describe('Integridad de tags [Deuda: ...] y [Evento: ...] ante descripciones largas (REQ-VAL-01)', () => {
    it('reserva la longitud del sufijo [Deuda: ...] antes de truncar para no superar 100 caracteres ni romper el tag', () => {
      const debtsService = TestBed.inject(DebtsService);
      debtsService.debts.set([
        {
          id: 'debt-vehiculo',
          name: 'Crédito Vehículo',
          person: 'Charlie',
          startDate: '2026-01-01',
          originalAmount: 40_000_000,
          currentBalance: 25_000_000,
          monthlyPayment: 900_000,
          annualInterestRate: 11,
          color: '#3b82f6',
          status: 'activa',
        },
      ]);

      const saveSpy = vi.fn();
      component.save.subscribe(saveSpy);

      const longDescription = 'Pago cuota extraordinaria correspondiente al mes actual con detalle extenso que excede el limite permitido';
      component['person'].set('Charlie');
      component['category'].set('Deudas');
      component['description'].set(longDescription);
      component['amount'].set('900000');
      component['onPaymentDestinationChange']('deuda');
      component['selectedDebtId'].set('debt-vehiculo');

      component['onSubmit']();

      expect(saveSpy).toHaveBeenCalledTimes(1);
      const emitted = saveSpy.mock.calls[0][0];
      expect(emitted.description.length).toBeLessThanOrEqual(100);
      expect(emitted.description.endsWith(' [Deuda: Crédito Vehículo]')).toBe(true);
    });

    it('reserva la longitud del sufijo [Evento: ...] antes de truncar para no superar 100 caracteres ni romper el tag', () => {
      const projectsService = TestBed.inject(ProjectsService);
      projectsService['projectsSignal'].set([
        {
          id: 'proj-vacaciones',
          name: 'Vacaciones Cartagena',
          budgetAmount: 5_000_000,
          currency: 'COP',
          person: 'Compartido',
          icon: '🏖️',
          color: '#06b6d4',
          status: 'activo',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ]);

      const saveSpy = vi.fn();
      component.save.subscribe(saveSpy);

      const longDescription = 'Reserva de hotel y tiquetes aereos para toda la familia incluyendo alimentacion y traslados aeropuerto';
      component['person'].set('Benny');
      component['category'].set('Viajes');
      component['description'].set(longDescription);
      component['amount'].set('1200000');
      component['onPaymentDestinationChange']('proyecto');
      component['selectedProjectId'].set('proj-vacaciones');

      component['onSubmit']();

      expect(saveSpy).toHaveBeenCalledTimes(1);
      const emitted = saveSpy.mock.calls[0][0];
      expect(emitted.description.length).toBeLessThanOrEqual(100);
      expect(emitted.description.endsWith(' [Evento: Vacaciones Cartagena]')).toBe(true);
    });

    it('no duplica el tag si la descripción ya contiene el nombre de la deuda y respeta el límite de 100 caracteres', () => {
      const debtsService = TestBed.inject(DebtsService);
      debtsService.debts.set([
        {
          id: 'debt-hipoteca',
          name: 'Hipoteca',
          person: 'Compartido',
          startDate: '2026-01-01',
          originalAmount: 50_000_000,
          currentBalance: 30_000_000,
          monthlyPayment: 500_000,
          annualInterestRate: 8,
          color: '#10b981',
          status: 'activa',
        },
      ]);

      const saveSpy = vi.fn();
      component.save.subscribe(saveSpy);

      component['person'].set('Charlie');
      component['category'].set('Servicios públicos');
      component['description'].set('Abono mensual a Hipoteca apartamento');
      component['amount'].set('500000');
      component['onPaymentDestinationChange']('deuda');
      component['selectedDebtId'].set('debt-hipoteca');

      component['onSubmit']();

      const emitted = saveSpy.mock.calls[0][0];
      expect(emitted.description).toBe('Abono mensual a Hipoteca apartamento');
      expect(emitted.description).not.toContain('[Deuda:');
    });

    it('triggers personal-tc-prompt for TC-compartida when paymentDestination is tc and handles Abono/Pago', () => {
      const saveSpy = vi.spyOn(component.save, 'emit');

      component['person'].set('Charlie');
      component['category'].set('TC-compartida');
      component['description'].set('Abono TC compartida');
      component['amount'].set('300000');
      component['onPaymentDestinationChange']('tc');

      component['onSubmit']();

      expect(component['confirmationType']()).toBe('personal-tc-prompt');
      expect(saveSpy).not.toHaveBeenCalled();

      component['confirmPersonalTcMovement']('payment');

      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(saveSpy.mock.calls[0][0]).toMatchObject({
        person: 'Charlie',
        category: 'TC-compartida',
        description: 'Abono TC compartida',
        amount: 300000,
      });
    });

    it('removes fixed expenses already paid in the selected month from Gastos Fijos list', async () => {
      const fixedService = TestBed.inject(FixedExpensesService);
      const expensesService = TestBed.inject(ExpensesService);

      await fixedService.addFixedExpense({
        name: 'Internet Hogar',
        expectedAmount: 95_000,
        person: 'Compartido',
        dueDay: 10,
        status: 'activo',
      });
      await fixedService.addFixedExpense({
        name: 'Administracion',
        expectedAmount: 250_000,
        person: 'Compartido',
        dueDay: 15,
        status: 'activo',
      });

      component['date'].set('2026-12-10');
      component['onMainCategoryChange']('Gastos Fijos');
      expect(component['subCategoryOptions']().map((o) => o.value)).toEqual([
        'Administracion',
        'Internet Hogar',
      ]);

      await expensesService.addExpense({
        date: '2026-12-03',
        person: 'Charlie',
        category: 'Internet Hogar',
        description: 'Pago Internet Hogar',
        amount: 95_000,
      });

      expect(component['subCategoryOptions']().map((o) => o.value)).toEqual(['Administracion']);

      await expensesService.addExpense({
        date: '2026-12-04',
        person: 'Benny',
        category: 'Administracion',
        description: 'Pago Administracion',
        amount: 250_000,
      });

      expect(component['subCategoryOptions']()).toEqual([
        { value: '', label: 'Todos los gastos fijos del mes ya están pagados' },
      ]);
    });
  });
});

