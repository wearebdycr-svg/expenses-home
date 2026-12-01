import { Injectable, computed, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import {
  AccessControl,
  BiometricAuthError,
  NativeBiometric,
  type Credentials,
  type NativeBiometricPlugin,
} from '@capgo/capacitor-native-biometric';

export const BIOMETRIC_SERVER_KEY = 'finanzas.hogar.supabase';

interface ProcessLikeEnv {
  env?: Record<string, string | undefined>;
}

function isTestEnvironment(): boolean {
  const proc = (globalThis as { process?: ProcessLikeEnv }).process;
  return (
    typeof proc !== 'undefined' &&
    (Boolean(proc.env?.['VITEST']) || proc.env?.['NODE_ENV'] === 'test')
  );
}

@Injectable({
  providedIn: 'root',
})
export class BiometricAuthService {
  readonly isAvailable = signal<boolean>(false);
  readonly hasSavedCredentials = signal<boolean>(false);
  readonly isChecking = signal<boolean>(false);

  readonly canUseBiometric = computed(
    () => this.isAvailable() && this.hasSavedCredentials(),
  );

  private plugin: NativeBiometricPlugin = NativeBiometric;
  private initPromise: Promise<void> | null = null;

  constructor() {
    if (!isTestEnvironment() && Capacitor.isNativePlatform()) {
      this.initPromise = this.refreshAvailability();
    }
  }

  /**
   * Permite inyectar un mock del plugin en pruebas unitarias sin depender de hardware nativo.
   */
  setPluginForTesting(plugin: NativeBiometricPlugin): void {
    this.plugin = plugin;
  }

  async ensureInitialized(): Promise<void> {
    if (this.initPromise) {
      await this.initPromise;
    }
  }

  async refreshAvailability(): Promise<void> {
    this.isChecking.set(true);
    try {
      const avail = await this.plugin.isAvailable({ useFallback: false });
      this.isAvailable.set(Boolean(avail.isAvailable));

      if (avail.isAvailable) {
        const saved = await this.plugin.isCredentialsSaved({
          server: BIOMETRIC_SERVER_KEY,
        });
        this.hasSavedCredentials.set(Boolean(saved.isSaved));
      } else {
        this.hasSavedCredentials.set(false);
      }
    } catch {
      this.isAvailable.set(false);
      this.hasSavedCredentials.set(false);
    } finally {
      this.isChecking.set(false);
    }
  }

  async saveCredentials(username: string, password: string): Promise<boolean> {
    if (!this.isAvailable()) {
      return false;
    }

    try {
      await this.plugin.setCredentials({
        server: BIOMETRIC_SERVER_KEY,
        username,
        password,
        accessControl: AccessControl.BIOMETRY_ANY,
        title: 'Guardar acceso con huella',
        negativeButtonText: 'Cancelar',
      });
      this.hasSavedCredentials.set(true);
      return true;
    } catch {
      return false;
    }
  }

  async unlockCredentials(): Promise<Credentials | null> {
    if (!this.canUseBiometric()) {
      return null;
    }

    try {
      const creds = await this.plugin.getSecureCredentials({
        server: BIOMETRIC_SERVER_KEY,
        title: 'Ingresar a Expenses Home',
        subtitle: 'Verifica tu huella para iniciar sesión',
        negativeButtonText: 'Usar contraseña',
      });
      if (creds?.username && creds?.password) {
        return creds;
      }
      return null;
    } catch (err: unknown) {
      const code = (err as { code?: number | string } | null)?.code;
      if (Number(code) === BiometricAuthError.NO_PROTECTED_CREDENTIALS_FOUND) {
        this.hasSavedCredentials.set(false);
      }
      return null;
    }
  }

  async clearCredentials(): Promise<void> {
    try {
      await this.plugin.deleteCredentials({ server: BIOMETRIC_SERVER_KEY });
    } catch {
      // Ignorar si no existían credenciales previas
    } finally {
      this.hasSavedCredentials.set(false);
    }
  }
}
