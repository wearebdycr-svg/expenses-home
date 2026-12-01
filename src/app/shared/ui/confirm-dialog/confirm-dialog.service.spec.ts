import { TestBed } from '@angular/core/testing';
import { ConfirmDialogService } from './confirm-dialog.service';

describe('ConfirmDialogService', () => {
  let service: ConfirmDialogService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ConfirmDialogService);
  });

  it('starts closed with empty message', () => {
    expect(service.state().isOpen).toBe(false);
    expect(service.state().options.message).toBe('');
  });

  it('opens with string or options object and resolves true on handleConfirm', async () => {
    const promise = service.confirm({
      title: 'Eliminar registro',
      message: '¿Deseas eliminar este elemento?',
      confirmText: 'Eliminar',
      confirmVariant: 'danger',
    });

    expect(service.state().isOpen).toBe(true);
    expect(service.state().options.title).toBe('Eliminar registro');
    expect(service.state().options.message).toBe('¿Deseas eliminar este elemento?');
    expect(service.state().options.confirmVariant).toBe('danger');

    service.handleConfirm();
    const result = await promise;
    expect(result).toBe(true);
    expect(service.state().isOpen).toBe(false);
  });

  it('resolves false on handleCancel', async () => {
    const promise = service.confirm('¿Continuar?');
    expect(service.state().isOpen).toBe(true);

    service.handleCancel();
    const result = await promise;
    expect(result).toBe(false);
    expect(service.state().isOpen).toBe(false);
  });

  it('resolves previous pending dialog with false if a new confirm is opened', async () => {
    const firstPromise = service.confirm('Primera confirmación');
    const secondPromise = service.confirm('Segunda confirmación');

    expect(await firstPromise).toBe(false);
    expect(service.state().options.message).toBe('Segunda confirmación');

    service.handleConfirm();
    expect(await secondPromise).toBe(true);
  });
});
