import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { BiometricAuthService } from '../../../core/services/biometric-auth.service';
import { SupabaseAuthService } from '../../../core/services/supabase-auth.service';
import { Icon } from '../icon/icon';

const LAST_EMAIL_STORAGE_KEY = 'expenses_home_last_email_v1';

@Component({
  selector: 'app-auth-login',
  standalone: true,
  imports: [CommonModule, FormsModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-login.html',
  styleUrl: './auth-login.css',
})
export class AuthLogin {
  protected readonly supabaseAuth = inject(SupabaseAuthService);
  protected readonly biometricAuth = inject(BiometricAuthService);

  authenticated = output<void>();

  protected readonly email = signal<string>(this.readLastEmail());
  protected readonly password = signal<string>('');
  protected readonly isSignUpMode = signal<boolean>(false);
  protected readonly showPassword = signal<boolean>(false);
  protected readonly enableBiometric = signal<boolean>(true);
  protected readonly isLoading = signal<boolean>(false);
  protected readonly errorMessage = signal<string>('');
  protected readonly successMessage = signal<string>('');

  private hasAutoPromptedBiometric = false;

  constructor() {
    effect(() => {
      if (
        !this.hasAutoPromptedBiometric &&
        this.biometricAuth.canUseBiometric() &&
        !this.isSignUpMode() &&
        !this.supabaseAuth.isLockedOut()
      ) {
        this.hasAutoPromptedBiometric = true;
        void this.onBiometricLogin();
      }
    });
  }

  protected toggleMode(): void {
    this.isSignUpMode.update((v) => !v);
    this.errorMessage.set('');
    this.successMessage.set('');
  }

  protected toggleShowPassword(): void {
    this.showPassword.update((v) => !v);
  }

  protected async onSubmit(): Promise<void> {
    if (this.supabaseAuth.isLockedOut()) {
      this.errorMessage.set(
        `Acceso bloqueado por seguridad. Espera ${this.supabaseAuth.lockoutRemainingSecs()} segundos.`
      );
      return;
    }

    const rawEmail = this.email().trim().toLowerCase();
    const rawPass = this.password();

    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      this.errorMessage.set('Por favor ingresa un correo electrónico válido.');
      return;
    }

    if (!rawPass || rawPass.length < 6) {
      this.errorMessage.set('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');

    try {
      if (this.isSignUpMode()) {
        const { error, user } = await this.supabaseAuth.signUp(rawEmail, rawPass);
        if (error) {
          this.handleAuthError(error);
          return;
        }
        if (this.supabaseAuth.isAuthenticated()) {
          this.authenticated.emit();
        } else if (user) {
          this.successMessage.set(
            '¡Cuenta creada! Revisa tu correo para confirmar tu cuenta antes de iniciar sesión.'
          );
          this.isSignUpMode.set(false);
        }
      } else {
        const { error } = await this.supabaseAuth.signInWithPassword(rawEmail, rawPass);
        if (error) {
          this.handleAuthError(error);
          return;
        }
        this.saveLastEmail(rawEmail);
        if (this.biometricAuth.isAvailable() && this.enableBiometric()) {
          await this.biometricAuth.saveCredentials(rawEmail, rawPass);
        }
        this.authenticated.emit();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.errorMessage.set('Error al conectar: ' + msg);
    } finally {
      this.isLoading.set(false);
    }
  }

  protected async onBiometricLogin(): Promise<void> {
    if (this.isLoading() || this.supabaseAuth.isLockedOut() || !this.biometricAuth.canUseBiometric()) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set('');
    this.successMessage.set('');

    try {
      const creds = await this.biometricAuth.unlockCredentials();
      if (!creds) {
        return;
      }

      const { error } = await this.supabaseAuth.signInWithPassword(
        creds.username,
        creds.password,
      );
      if (error) {
        if (error.message.toLowerCase().includes('invalid login credentials')) {
          await this.biometricAuth.clearCredentials();
          this.errorMessage.set(
            'La contraseña cambió o expiró. Inicia sesión con tu contraseña para actualizar la huella.',
          );
        } else {
          this.handleAuthError(error);
        }
        return;
      }

      this.saveLastEmail(creds.username);
      this.authenticated.emit();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.errorMessage.set('Error al verificar huella: ' + msg);
    } finally {
      this.isLoading.set(false);
    }
  }

  protected async onForgetBiometric(): Promise<void> {
    await this.biometricAuth.clearCredentials();
    this.successMessage.set('Huella desvinculada de este dispositivo.');
  }

  private readLastEmail(): string {
    if (typeof localStorage === 'undefined') return '';
    try {
      return localStorage.getItem(LAST_EMAIL_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  }

  private saveLastEmail(email: string): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(LAST_EMAIL_STORAGE_KEY, email);
    } catch {
      // Ignorar fallos de almacenamiento
    }
  }

  private handleAuthError(error: Error): void {
    const msg = (error.message || '').toLowerCase();
    if (msg.includes('invalid login credentials') || msg.includes('invalid credentials')) {
      this.errorMessage.set('Correo o contraseña incorrectos.');
    } else if (msg.includes('email not confirmed')) {
      this.errorMessage.set('Tu correo aún no ha sido confirmado. Revisa tu bandeja de entrada.');
    } else if (msg.includes('already registered') || msg.includes('user already registered')) {
      this.errorMessage.set('Este correo ya está registrado. Intenta iniciar sesión.');
    } else if (msg.includes('rate limit') || msg.includes('too many requests')) {
      this.errorMessage.set('Demasiados intentos. Espera un momento antes de volver a intentar.');
    } else {
      this.errorMessage.set(error.message || 'No se pudo completar la autenticación.');
    }
  }
}
