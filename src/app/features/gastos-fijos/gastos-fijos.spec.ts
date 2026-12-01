import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { GastosFijosPage } from './gastos-fijos';
import { FixedExpensesService } from './data/fixed-expenses.service';
import type { FixedExpense, FixedExpenseDraft } from './data/fixed-expense.model';
import { ConfirmDialogService } from '../../shared/ui/confirm-dialog/confirm-dialog.service';
import { ToastService } from '../../core/services/toast.service';

describe('GastosFijosPage', () => {
  let fixture: ComponentFixture<GastosFijosPage>;
  let component: GastosFijosPage;
  let service: FixedExpensesService;
  let confirmDialog: ConfirmDialogService;
  let toastService: ToastService;

  const sampleFixed: FixedExpense = {
    id: 'fe-1',
    name: 'Somos Internet',
    expectedAmount: 85_000,
    person: 'Compartido',
    dueDay: 5,
    status: 'activo',
    createdAt: '2026-11-19T00:00:00Z',
  };

  const sampleDraft: FixedExpenseDraft = {
    name: 'Somos Internet',
    expectedAmount: 85_000,
    person: 'Compartido',
    dueDay: 5,
    status: 'activo',
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GastosFijosPage],
    }).compileComponents();

    fixture = TestBed.createComponent(GastosFijosPage);
    component = fixture.componentInstance;
    service = TestBed.inject(FixedExpensesService);
    confirmDialog = TestBed.inject(ConfirmDialogService);
    toastService = TestBed.inject(ToastService);
    fixture.detectChanges();
  });

  it('creates a fixed expense onSave and closes modal when service succeeds', async () => {
    const addSpy = vi.spyOn(service, 'addFixedExpense').mockResolvedValue(sampleFixed);
    const toastSuccessSpy = vi.spyOn(toastService, 'success');

    component['openCreateModal']();
    expect(component['isModalOpen']()).toBe(true);

    await component['onSave'](sampleDraft);

    expect(addSpy).toHaveBeenCalledWith(sampleDraft);
    expect(toastSuccessSpy).toHaveBeenCalledWith(expect.stringContaining('creado'));
    expect(component['isModalOpen']()).toBe(false);
  });

  it('updates a fixed expense onSave when editing and closes modal', async () => {
    const updateSpy = vi.spyOn(service, 'updateFixedExpense').mockResolvedValue(undefined);
    const toastSuccessSpy = vi.spyOn(toastService, 'success');

    component['openEditModal'](sampleFixed);
    await component['onSave'](sampleDraft);

    expect(updateSpy).toHaveBeenCalledWith(sampleFixed.id, sampleDraft);
    expect(toastSuccessSpy).toHaveBeenCalledWith(expect.stringContaining('actualizado'));
    expect(component['isModalOpen']()).toBe(false);
  });

  it('shows toastService.error and keeps modal open when onSave fails', async () => {
    vi.spyOn(service, 'addFixedExpense').mockRejectedValue(new Error('DB save failed'));
    const toastErrorSpy = vi.spyOn(toastService, 'error');

    component['openCreateModal']();
    await component['onSave'](sampleDraft);

    expect(toastErrorSpy).toHaveBeenCalledWith(expect.stringContaining('DB save failed'));
    expect(component['isModalOpen']()).toBe(true);
  });

  it('deletes fixed expense when user confirms via ConfirmDialogService', async () => {
    const confirmSpy = vi.spyOn(confirmDialog, 'confirm').mockResolvedValue(true);
    const deleteSpy = vi.spyOn(service, 'deleteFixedExpense').mockResolvedValue(undefined);
    const toastSuccessSpy = vi.spyOn(toastService, 'success');

    await component['onDelete'](sampleFixed);

    expect(confirmSpy).toHaveBeenCalled();
    expect(deleteSpy).toHaveBeenCalledWith(sampleFixed.id);
    expect(toastSuccessSpy).toHaveBeenCalledWith(expect.stringContaining('eliminado'));
  });

  it('does not delete fixed expense when user cancels confirmation', async () => {
    const confirmSpy = vi.spyOn(confirmDialog, 'confirm').mockResolvedValue(false);
    const deleteSpy = vi.spyOn(service, 'deleteFixedExpense').mockResolvedValue(undefined);

    await component['onDelete'](sampleFixed);

    expect(confirmSpy).toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
  });
});
