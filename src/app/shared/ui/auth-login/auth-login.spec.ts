import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthLogin } from './auth-login';
import { BiometricAuthService } from '../../../core/services/biometric-auth.service';
import { SupabaseAuthService } from '../../../core/services/supabase-auth.service';
import { SupabaseService } from '../../../core/services/supabase.service';

describe('AuthLogin', () => {
  let component: AuthLogin;
  let fixture: ComponentFixture<AuthLogin>;
  let supabaseAuth: SupabaseAuthService;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AuthLogin],
      providers: [SupabaseAuthService, SupabaseService],
    }).compileComponents();

    fixture = TestBed.createComponent(AuthLogin);
    component = fixture.componentInstance;
    supabaseAuth = TestBed.inject(SupabaseAuthService);
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should validate empty or invalid email', async () => {
    component['email'].set('invalid-email');
    await component['onSubmit']();
    expect(component['errorMessage']()).toContain('correo electrónico válido');
  });

  it('should validate short password (< 6 chars)', async () => {
    component['email'].set('charlie@familia.com');
    component['password'].set('12345');
    await component['onSubmit']();
    expect(component['errorMessage']()).toContain('al menos 6 caracteres');
  });

  it('should call SupabaseAuthService.signInWithPassword and emit authenticated on success', async () => {
    const signInSpy = vi
      .spyOn(supabaseAuth, 'signInWithPassword')
      .mockResolvedValue({ error: null });

    let emitted = false;
    component.authenticated.subscribe(() => {
      emitted = true;
    });

    component['email'].set('charlie@familia.com');
    component['password'].set('claveSegura123');
    await component['onSubmit']();

    expect(signInSpy).toHaveBeenCalledWith('charlie@familia.com', 'claveSegura123');
    expect(emitted).toBe(true);
    expect(component['errorMessage']()).toBe('');
  });

  it('should show localized error when Supabase credentials are invalid', async () => {
    vi.spyOn(supabaseAuth, 'signInWithPassword').mockResolvedValue({
      error: new Error('Invalid login credentials'),
    });

    let emitted = false;
    component.authenticated.subscribe(() => {
      emitted = true;
    });

    component['email'].set('charlie@familia.com');
    component['password'].set('clave_incorrecta_123');
    await component['onSubmit']();

    expect(emitted).toBe(false);
    expect(component['errorMessage']()).toContain('Correo o contraseña incorrectos');
  });

  it('should show email confirmation message after signUp when session awaits verification', async () => {
    supabaseAuth.isAuthenticated.set(false);
    vi.spyOn(supabaseAuth, 'signUp').mockResolvedValue({
      error: null,
      user: { id: 'u-1', email: 'nuevo@familia.com' } as never,
    });

    component['toggleMode']();
    expect(component['isSignUpMode']()).toBe(true);

    component['email'].set('nuevo@familia.com');
    component['password'].set('secreta123');
    await component['onSubmit']();

    expect(component['successMessage']()).toContain('Revisa tu correo');
    expect(component['isSignUpMode']()).toBe(false);
  });

  it('should toggle password visibility', () => {
    expect(component['showPassword']()).toBe(false);
    component['toggleShowPassword']();
    expect(component['showPassword']()).toBe(true);
  });

  it('should display expired inactivity notice and lockout warning from SupabaseAuthService', () => {
    supabaseAuth.expiredNotice.set('Tu sesión expiró por inactividad (10 minutos).');
    supabaseAuth.isLockedOut.set(true);
    supabaseAuth.lockoutRemainingSecs.set(25);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Tu sesión expiró por inactividad (10 minutos).');
    expect(text).toContain('Espera 25 segundos.');

    const submitBtn = (fixture.nativeElement as HTMLElement).querySelector(
      '.submit-btn'
    ) as HTMLButtonElement | null;
    expect(submitBtn?.disabled).toBe(true);
  });

  it('saves biometric credentials on manual login when biometry is available and opted in', async () => {
    const biometric = TestBed.inject(BiometricAuthService);
    biometric.isAvailable.set(true);
    const saveSpy = vi.spyOn(biometric, 'saveCredentials').mockResolvedValue(true);
    vi.spyOn(supabaseAuth, 'signInWithPassword').mockResolvedValue({ error: null });

    component['email'].set('charlie@familia.com');
    component['password'].set('password123');
    await component['onSubmit']();

    expect(saveSpy).toHaveBeenCalledWith('charlie@familia.com', 'password123');
  });

  it('renders biometric login button and signs in via SupabaseAuthService on fingerprint unlock', async () => {
    const biometric = TestBed.inject(BiometricAuthService);
    biometric.isAvailable.set(true);
    biometric.hasSavedCredentials.set(true);
    const unlockSpy = vi
      .spyOn(biometric, 'unlockCredentials')
      .mockResolvedValue({ username: 'benny@familia.com', password: 'secret-password' });
    const signInSpy = vi
      .spyOn(supabaseAuth, 'signInWithPassword')
      .mockResolvedValue({ error: null });
    const emitSpy = vi.spyOn(component.authenticated, 'emit');

    component['hasAutoPromptedBiometric'] = true;
    fixture.detectChanges();

    const bioBtn = (fixture.nativeElement as HTMLElement).querySelector('.biometric-login-btn');
    expect(bioBtn).not.toBeNull();

    await component['onBiometricLogin']();

    expect(unlockSpy).toHaveBeenCalled();
    expect(signInSpy).toHaveBeenCalledWith('benny@familia.com', 'secret-password');
    expect(emitSpy).toHaveBeenCalled();
  });

  it('clears saved biometric credentials if Supabase rejects stored credentials as invalid', async () => {
    const biometric = TestBed.inject(BiometricAuthService);
    biometric.isAvailable.set(true);
    biometric.hasSavedCredentials.set(true);
    vi.spyOn(biometric, 'unlockCredentials').mockResolvedValue({
      username: 'benny@familia.com',
      password: 'old-password',
    });
    vi.spyOn(supabaseAuth, 'signInWithPassword').mockResolvedValue({
      error: new Error('Invalid login credentials'),
    });
    const clearSpy = vi.spyOn(biometric, 'clearCredentials').mockResolvedValue(undefined);

    component['hasAutoPromptedBiometric'] = true;
    await component['onBiometricLogin']();

    expect(clearSpy).toHaveBeenCalled();
    expect(component['errorMessage']()).toContain('La contraseña cambió o expiró');
  });
});
