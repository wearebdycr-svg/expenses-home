import { TestBed } from '@angular/core/testing';
import { ConfirmDialogComponent } from './confirm-dialog.component';
import { ConfirmDialogService } from './confirm-dialog.service';

describe('ConfirmDialogComponent', () => {
  let service: ConfirmDialogService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ConfirmDialogComponent],
    }).compileComponents();
    service = TestBed.inject(ConfirmDialogService);
  });

  it('does not render modal when closed', () => {
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('renders accessible alertdialog when open and resolves true on confirm click', async () => {
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    const promise = service.confirm({
      title: 'Eliminar gasto',
      message: '¿Seguro que deseas eliminar?',
      confirmText: 'Eliminar',
      confirmVariant: 'danger',
    });
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('[role="alertdialog"]') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('Eliminar gasto');
    expect(dialog.textContent).toContain('¿Seguro que deseas eliminar?');

    const confirmBtn = fixture.nativeElement.querySelector('.confirm-btn-danger') as HTMLButtonElement;
    confirmBtn.click();
    fixture.detectChanges();

    expect(await promise).toBe(true);
    expect(fixture.nativeElement.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('resolves false on cancel click and Escape keydown', async () => {
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    const first = service.confirm('¿Cancelar con botón?');
    fixture.detectChanges();

    const cancelBtn = fixture.nativeElement.querySelector('.confirm-btn-cancel') as HTMLButtonElement;
    cancelBtn.click();
    fixture.detectChanges();
    expect(await first).toBe(false);

    const second = service.confirm('¿Cancelar con Escape?');
    fixture.detectChanges();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(await second).toBe(false);
  });
});
