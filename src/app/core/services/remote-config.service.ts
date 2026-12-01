import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getRemoteConfig,
  fetchAndActivate,
  getValue,
  RemoteConfig,
} from 'firebase/remote-config';
import { environment } from '../../../environments/environment';
import { SupabaseService } from './supabase.service';
import { ToastService } from './toast.service';

const STORAGE_CUSTOM_BUDGETS_KEY = 'expenses_home_category_budgets_v1';

export interface RemoteConfigValues {
  daily_reminder_morning_hour: number;
  daily_reminder_evening_hour: number;
  daily_reminder_hour?: number;
  daily_reminder_message: string;
  daily_reminder_morning_message: string;
  daily_reminder_evening_message: string;
  tc_weekly_budget: number;
  budget_hogar: number;
  budget_alimentacion: number;
  budget_restaurantes: number;
  budget_transporte: number;
  budget_entretenimiento: number;
  alert_threshold_pct: number;
  enable_push_alerts: boolean;
}

export const DEFAULT_REMOTE_CONFIG: RemoteConfigValues = {
  daily_reminder_hour: 19,
  daily_reminder_morning_hour: 19,
  daily_reminder_evening_hour: 19,
  daily_reminder_message: 'Recuerda registrar los gastos que tuviste hoy para mantener las cuentas al día',
  daily_reminder_morning_message: 'Recuerda registrar los gastos que tuviste hoy para mantener las cuentas al día',
  daily_reminder_evening_message: 'Recuerda registrar los gastos que tuviste hoy para mantener las cuentas al día',
  tc_weekly_budget: 100_000,
  budget_hogar: 2_500_000,
  budget_alimentacion: 2_000_000,
  budget_restaurantes: 1_000_000,
  budget_transporte: 800_000,
  budget_entretenimiento: 500_000,
  alert_threshold_pct: 80,
  enable_push_alerts: true,
};

@Injectable({
  providedIn: 'root',
})
export class RemoteConfigService {
  private readonly supabase = inject(SupabaseService);
  private readonly toastService = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private remoteConfigInstance: RemoteConfig | null = null;
  private realtimeChannel: ReturnType<SupabaseService['client']['channel']> | null = null;

  // Signals reactivos para el estado global (Criterio 1.1 y 2.1)
  readonly isLoaded = signal<boolean>(false);
  readonly dailyReminderHour = signal<number>(DEFAULT_REMOTE_CONFIG.daily_reminder_hour ?? DEFAULT_REMOTE_CONFIG.daily_reminder_evening_hour);
  readonly dailyReminderMorningHour = signal<number>(DEFAULT_REMOTE_CONFIG.daily_reminder_morning_hour);
  readonly dailyReminderEveningHour = signal<number>(DEFAULT_REMOTE_CONFIG.daily_reminder_evening_hour);
  readonly dailyReminderMessage = signal<string>(DEFAULT_REMOTE_CONFIG.daily_reminder_message);
  readonly dailyReminderMorningMessage = signal<string>(DEFAULT_REMOTE_CONFIG.daily_reminder_morning_message);
  readonly dailyReminderEveningMessage = signal<string>(DEFAULT_REMOTE_CONFIG.daily_reminder_evening_message);
  readonly tcWeeklyBudget = signal<number>(DEFAULT_REMOTE_CONFIG.tc_weekly_budget);
  readonly budgetHogar = signal<number>(DEFAULT_REMOTE_CONFIG.budget_hogar);
  readonly budgetAlimentacion = signal<number>(DEFAULT_REMOTE_CONFIG.budget_alimentacion);
  readonly budgetRestaurantes = signal<number>(DEFAULT_REMOTE_CONFIG.budget_restaurantes);
  readonly budgetTransporte = signal<number>(DEFAULT_REMOTE_CONFIG.budget_transporte);
  readonly budgetEntretenimiento = signal<number>(DEFAULT_REMOTE_CONFIG.budget_entretenimiento);
  readonly alertThresholdPct = signal<number>(DEFAULT_REMOTE_CONFIG.alert_threshold_pct);
  readonly enablePushAlerts = signal<boolean>(DEFAULT_REMOTE_CONFIG.enable_push_alerts);

  // Topes personalizados definidos por el usuario (sobreescriben o complementan los defaults)
  readonly customBudgets = signal<Record<string, number>>(this.loadCustomBudgetsFromStorage());

  /**
   * Mapa de presupuestos por categoría normalizada para consulta inmediata en UI
   */
  readonly budgetsByCategory = computed<Record<string, number>>(() => {
    const base: Record<string, number> = {
      Hogar: this.budgetHogar(),
      Mercado: this.budgetAlimentacion(),
      Alimentación: this.budgetAlimentacion(),
      Transporte: this.budgetTransporte(),
      'Entretenimiento/salidas': this.budgetEntretenimiento(),
      Restaurantes: this.budgetRestaurantes(),
      'Restaurantes/domicilios': this.budgetRestaurantes(),
    };

    const customs = this.customBudgets();
    const merged: Record<string, number> = { ...base };
    for (const [cat, amt] of Object.entries(customs)) {
      if (cat.startsWith('__cron_')) {
        continue;
      }
      const lower = cat.trim().toLowerCase();
      const existingKey = Object.keys(merged).find((k) => k.trim().toLowerCase() === lower) || cat;
      if (amt > 0) {
        merged[existingKey] = amt;
      } else if (amt === 0) {
        delete merged[existingKey];
      }
    }
    return merged;
  });

  constructor() {
    this.initRemoteConfig();
    this.loadBudgetsFromDb();
    this.setupRealtime();
  }

  /**
   * Retorna el tope presupuestal para una categoría dada,
   * o null si no tiene un tope predefinido.
   */
  getBudgetForCategory(category: string): number | null {
    if (!category || category.startsWith('__cron_')) return null;
    const map = this.budgetsByCategory();
    if (category in map) {
      return map[category];
    }
    const clean = category.trim().toLowerCase();
    for (const [k, v] of Object.entries(map)) {
      if (k.trim().toLowerCase() === clean) {
        return v;
      }
    }
    return null;
  }

  /**
   * Asigna o elimina el tope presupuestal de una categoría
   * Si amount es null o <= 0, se remueve el tope.
   */
  async setCategoryBudget(category: string, amount: number | null, forceInTest = false): Promise<void> {
    const cleanCat = category.trim();
    if (cleanCat.startsWith('__cron_')) return;

    const previous = { ...this.customBudgets() };
    const current = { ...previous };
    if (amount === null || amount <= 0) {
      delete current[cleanCat]; // 0 o null elimina la clave para evitar resurrección zombi
    } else {
      current[cleanCat] = Math.round(amount);
    }

    this.customBudgets.set(current);
    this.saveCustomBudgetsToStorage(current);

    // Sincronizar en base de datos Supabase
    await this.syncBudgetToDb(
      cleanCat,
      amount && amount > 0 ? Math.round(amount) : 0,
      forceInTest,
      previous,
    );
  }

  private loadCustomBudgetsFromStorage(): Record<string, number> {
    if (typeof localStorage === 'undefined') return {};
    try {
      const stored = localStorage.getItem(STORAGE_CUSTOM_BUDGETS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') {
          const sanitized: Record<string, number> = {};
          for (const [key, val] of Object.entries(parsed)) {
            if (typeof key === 'string' && !key.startsWith('__cron_') && typeof val === 'number' && val > 0) {
              sanitized[key] = val;
            }
          }
          return sanitized;
        }
      }
    } catch (e) {
      console.warn('Error leyendo topes de localStorage:', e);
    }
    return {};
  }

  private saveCustomBudgetsToStorage(budgets: Record<string, number>): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_CUSTOM_BUDGETS_KEY, JSON.stringify(budgets));
    } catch (e) {
      console.warn('Error guardando topes en localStorage:', e);
    }
  }

  async loadBudgetsFromDb(forceInTest = false): Promise<void> {
    const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
    if (!forceInTest && (proc?.env?.['NODE_ENV'] === 'test' || proc?.env?.['VITEST'])) {
      return;
    }

    try {
      const { data, error } = await this.supabase.client
        .from('category_budgets')
        .select('*');

      if (error) {
        // Si la tabla no existe en la base de datos aún o hay error de red, continuamos con localStorage
        return;
      }

      if (data && Array.isArray(data)) {
        // La base de datos es la fuente de verdad.
        // Construimos el mapa exclusivamente con las filas válidas (no sentinelas __cron_ y monto > 0)
        const map: Record<string, number> = {};
        for (const row of data) {
          const cat = row.category ? String(row.category).trim() : '';
          const amt = Number(row.amount);
          if (cat && !cat.startsWith('__cron_') && !isNaN(amt) && amt > 0) {
            map[cat] = Math.round(amt);
          }
        }
        this.customBudgets.set(map);
        this.saveCustomBudgetsToStorage(map);
      }
    } catch {
      // Offline / tolerante a fallos
    }
  }

  private async syncBudgetToDb(
    category: string,
    amount: number,
    forceInTest = false,
    previous?: Record<string, number>,
  ): Promise<void> {
    const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
    if (!forceInTest && (proc?.env?.['NODE_ENV'] === 'test' || proc?.env?.['VITEST'])) {
      return;
    }

    const rollback = () => {
      if (previous !== undefined) {
        this.customBudgets.set(previous);
        this.saveCustomBudgetsToStorage(previous);
      }
    };

    try {
      if (amount <= 0) {
        const { error } = await this.supabase.client
          .from('category_budgets')
          .delete()
          .eq('category', category);

        if (error) {
          console.error('Error eliminando tope en Supabase:', error.message);
          rollback();
          this.toastService.error(`Error guardando tope en BD: ${error.message}`);
        }
      } else {
        const { error } = await this.supabase.client
          .from('category_budgets')
          .upsert({ category, amount, updated_at: new Date().toISOString() }, { onConflict: 'category' });

        if (error) {
          console.error('Error guardando tope en Supabase:', error.message);
          rollback();
          this.toastService.error(`Error guardando tope en BD: ${error.message}`);
        }
      }
    } catch (err: unknown) {
      console.warn('No se pudo sincronizar tope en Supabase:', err);
      rollback();
      this.toastService.error('Error de conexión al guardar tope en base de datos');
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
        .channel('public:category_budgets')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'category_budgets' },
          () => {
            this.loadBudgetsFromDb();
          },
        )
        .subscribe();

      this.destroyRef.onDestroy(() => {
        if (this.realtimeChannel) {
          void this.supabase.client.removeChannel(this.realtimeChannel);
          this.realtimeChannel = null;
        }
      });
    } catch (err) {
      console.warn('Realtime subscription no disponible para category_budgets:', err);
    }
  }

  /**
   * Inicializa el SDK de Firebase y descarga los valores de Remote Config.
   * Tolerante a fallos si el cliente está fuera de línea o si no hay credenciales activas.
   */
  async initRemoteConfig(): Promise<void> {
    if (typeof window === 'undefined') {
      return;
    }

    const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
    if (proc?.env?.['NODE_ENV'] === 'test' || proc?.env?.['VITEST']) {
      this.applyConfigValues(DEFAULT_REMOTE_CONFIG);
      this.isLoaded.set(true);
      return;
    }

    const firebaseConfig = environment.firebase;
    // Si no hay configuración o estamos en pruebas unitarias sin API key real
    if (!firebaseConfig || !firebaseConfig.apiKey || !firebaseConfig.projectId) {
      this.applyConfigValues(DEFAULT_REMOTE_CONFIG);
      this.isLoaded.set(true);
      return;
    }

    try {
      const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
      const rc = getRemoteConfig(app);
      this.remoteConfigInstance = rc;

      // Criterio 1.2: Configuración de caché / fetch interval
      rc.settings.minimumFetchIntervalMillis = environment.production ? 3600000 : 0;
      rc.defaultConfig = DEFAULT_REMOTE_CONFIG as unknown as Record<string, string | number | boolean>;

      await fetchAndActivate(rc);

      // Criterio 2.1: Actualizar signals desde Remote Config
      this.dailyReminderMorningHour.set(getValue(rc, 'daily_reminder_morning_hour').asNumber() || DEFAULT_REMOTE_CONFIG.daily_reminder_morning_hour);
      this.dailyReminderEveningHour.set(getValue(rc, 'daily_reminder_evening_hour').asNumber() || DEFAULT_REMOTE_CONFIG.daily_reminder_evening_hour);
      this.dailyReminderHour.set(this.dailyReminderEveningHour());
      this.dailyReminderMessage.set(getValue(rc, 'daily_reminder_message').asString() || DEFAULT_REMOTE_CONFIG.daily_reminder_message);
      this.dailyReminderMorningMessage.set(getValue(rc, 'daily_reminder_morning_message').asString() || DEFAULT_REMOTE_CONFIG.daily_reminder_morning_message);
      this.dailyReminderEveningMessage.set(getValue(rc, 'daily_reminder_evening_message').asString() || DEFAULT_REMOTE_CONFIG.daily_reminder_evening_message);
      this.tcWeeklyBudget.set(getValue(rc, 'tc_weekly_budget').asNumber() || DEFAULT_REMOTE_CONFIG.tc_weekly_budget);
      this.budgetHogar.set(getValue(rc, 'budget_hogar').asNumber() || DEFAULT_REMOTE_CONFIG.budget_hogar);
      this.budgetAlimentacion.set(getValue(rc, 'budget_alimentacion').asNumber() || DEFAULT_REMOTE_CONFIG.budget_alimentacion);
      this.budgetRestaurantes.set(getValue(rc, 'budget_restaurantes').asNumber() || DEFAULT_REMOTE_CONFIG.budget_restaurantes);
      this.budgetTransporte.set(getValue(rc, 'budget_transporte').asNumber() || DEFAULT_REMOTE_CONFIG.budget_transporte);
      this.budgetEntretenimiento.set(getValue(rc, 'budget_entretenimiento').asNumber() || DEFAULT_REMOTE_CONFIG.budget_entretenimiento);
      this.alertThresholdPct.set(getValue(rc, 'alert_threshold_pct').asNumber() || DEFAULT_REMOTE_CONFIG.alert_threshold_pct);
      this.enablePushAlerts.set(getValue(rc, 'enable_push_alerts').asBoolean());

      this.isLoaded.set(true);
    } catch (err) {
      console.warn('Firebase Remote Config: Error al sincronizar, usando valores por defecto:', err);
      this.applyConfigValues(DEFAULT_REMOTE_CONFIG);
      this.isLoaded.set(true);
    }
  }

  private applyConfigValues(values: RemoteConfigValues): void {
    this.dailyReminderHour.set(values.daily_reminder_hour ?? values.daily_reminder_evening_hour);
    this.dailyReminderMorningHour.set(values.daily_reminder_morning_hour);
    this.dailyReminderEveningHour.set(values.daily_reminder_evening_hour);
    this.dailyReminderMessage.set(values.daily_reminder_message);
    this.dailyReminderMorningMessage.set(values.daily_reminder_morning_message);
    this.dailyReminderEveningMessage.set(values.daily_reminder_evening_message);
    this.tcWeeklyBudget.set(values.tc_weekly_budget);
    this.budgetHogar.set(values.budget_hogar);
    this.budgetAlimentacion.set(values.budget_alimentacion);
    this.budgetRestaurantes.set(values.budget_restaurantes);
    this.budgetTransporte.set(values.budget_transporte);
    this.budgetEntretenimiento.set(values.budget_entretenimiento);
    this.alertThresholdPct.set(values.alert_threshold_pct);
    this.enablePushAlerts.set(values.enable_push_alerts);
  }
}
