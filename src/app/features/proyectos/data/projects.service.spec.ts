import { TestBed } from '@angular/core/testing';
import { ProjectsService } from './projects.service';

describe('ProjectsService - Módulo Proyectos & Eventos', () => {
  let service: ProjectsService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(ProjectsService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('starts with empty projects list when storage is cleared', () => {
    expect(service.projects().length).toBe(0);
    expect(service.filteredProjects().length).toBe(0);
    expect(service.summary().totalBudget).toBe(0);
    expect(service.summary().totalSpent).toBe(0);
    expect(service.summary().totalRemaining).toBe(0);
  });

  it('creates a project, calculates metrics and respects initial budget', async () => {
    const project = await service.addProject({
      name: 'Paseo Fin de Año',
      budgetAmount: 5_000_000,
      person: 'Compartido',
      icon: '✈️',
      color: '#3B82F6',
      status: 'activo',
    });

    expect(service.projects().length).toBe(1);
    expect(project.name).toBe('Paseo Fin de Año');
    expect(project.budgetAmount).toBe(5_000_000);

    const metrics = service.getProjectMetrics(project.id);
    expect(metrics.totalExpenses).toBe(0);
    expect(metrics.remainingBudget).toBe(5_000_000);
    expect(metrics.isOverBudget).toBe(false);
    expect(metrics.progressPercentage).toBe(0);
  });

  it('supports creating a project in USD and calculates USD expenses correctly', async () => {
    const project = await service.addProject({
      name: 'Viaje Disney Orlando',
      budgetAmount: 3_000,
      currency: 'USD',
      person: 'Compartido',
      icon: '✈️',
      color: '#10B981',
      status: 'activo',
    });

    expect(project.currency).toBe('USD');
    expect(project.budgetAmount).toBe(3_000);

    await service.addProjectExpense({
      projectId: project.id,
      date: '2026-11-01',
      description: 'Entradas parques Disney',
      amount: 1_200,
      amountUsd: 1_200,
      currency: 'USD',
      person: 'Charlie',
      category: 'Entretenimiento',
    });

    const metrics = service.getProjectMetrics(project.id);
    expect(metrics.totalExpenses).toBe(1_200);
    expect(metrics.remainingBudget).toBe(1_800);
    expect(metrics.isOverBudget).toBe(false);
    expect(metrics.progressPercentage).toBe(40);
  });

  it('discounts expenses from budget accurately', async () => {
    const project = await service.addProject({
      name: 'Asado Fin de Semana',
      budgetAmount: 300_000,
      person: 'Charlie',
      icon: '🥩',
      color: '#F59E0B',
      status: 'activo',
    });

    await service.addProjectExpense({
      projectId: project.id,
      date: '2026-10-28',
      description: 'Carne y carbón',
      amount: 180_000,
      person: 'Charlie',
      category: 'Alimentación',
    });

    const metrics = service.getProjectMetrics(project.id);
    expect(metrics.totalExpenses).toBe(180_000);
    expect(metrics.remainingBudget).toBe(120_000);
    expect(metrics.isOverBudget).toBe(false);
    expect(metrics.progressPercentage).toBe(60);
  });

  it('detects over-budget correctly when expenses exceed the planned budget', async () => {
    const project = await service.addProject({
      name: 'Asado con Amigos',
      budgetAmount: 200_000,
      person: 'Compartido',
      icon: '🥩',
      color: '#F43F5E',
      status: 'activo',
    });

    // Gastamos 250.000 de un presupuesto de 200.000
    await service.addProjectExpense({
      projectId: project.id,
      date: '2026-10-28',
      description: 'Compras varias',
      amount: 250_000,
      person: 'Charlie',
      category: 'General',
    });

    const metrics = service.getProjectMetrics(project.id);
    expect(metrics.totalExpenses).toBe(250_000);
    expect(metrics.remainingBudget).toBe(0);
    expect(metrics.isOverBudget).toBe(true);
    expect(metrics.overBudgetAmount).toBe(50_000);
    expect(metrics.progressPercentage).toBe(125);
  });

  it('tracks individual contributions by person for shared projects', async () => {
    const project = await service.addProject({
      name: 'Viaje a Santa Marta',
      budgetAmount: 4_000_000,
      person: 'Compartido',
      icon: '🏖️',
      color: '#06B6D4',
      status: 'activo',
    });

    await service.addProjectExpense({
      projectId: project.id,
      date: '2026-10-15',
      description: 'Tiquetes avión (Charlie)',
      amount: 1_200_000,
      person: 'Charlie',
    });

    await service.addProjectExpense({
      projectId: project.id,
      date: '2026-10-16',
      description: 'Hotel reserva (Benny)',
      amount: 1_500_000,
      person: 'Benny',
    });

    const metrics = service.getProjectMetrics(project.id);
    expect(metrics.totalExpenses).toBe(2_700_000);
    expect(metrics.remainingBudget).toBe(1_300_000);
    expect(metrics.byPerson.Charlie).toBe(1_200_000);
    expect(metrics.byPerson.Benny).toBe(1_500_000);
  });

  it('filters projects by person and status', async () => {
    await service.addProject({
      name: 'Paseo Compartido',
      budgetAmount: 1_000_000,
      person: 'Compartido',
      icon: '✈️',
      color: '#10B981',
      status: 'activo',
    });

    await service.addProject({
      name: 'Curso Charlie',
      budgetAmount: 500_000,
      person: 'Charlie',
      icon: '🎓',
      color: '#F59E0B',
      status: 'activo',
    });

    await service.addProject({
      name: 'Regalo Benny',
      budgetAmount: 300_000,
      person: 'Benny',
      icon: '🎁',
      color: '#3B82F6',
      status: 'completado',
    });

    // Filtro por defecto: activo, Todos
    expect(service.filteredProjects().length).toBe(2);

    // Filtro por Benny
    service.personFilter.set('Benny');
    expect(service.filteredProjects().length).toBe(0); // Porque el de Benny está completado y el filtro es activo

    // Ver completados de Benny
    service.statusFilter.set('completado');
    expect(service.filteredProjects().length).toBe(1);
    expect(service.filteredProjects()[0].name).toBe('Regalo Benny');

    // Ver todos los de Charlie
    service.personFilter.set('Charlie');
    service.statusFilter.set('todos');
    expect(service.filteredProjects().length).toBe(1);
    expect(service.filteredProjects()[0].name).toBe('Curso Charlie');
  });

  it('updates and deletes projects and cascaded expenses', async () => {
    const project = await service.addProject({
      name: 'Proyecto Temporal',
      budgetAmount: 500_000,
      person: 'Charlie',
      icon: '🛠️',
      color: '#3B82F6',
      status: 'activo',
    });

    await service.addProjectExpense({
      projectId: project.id,
      date: '2026-10-20',
      description: 'Herramienta',
      amount: 100_000,
      person: 'Charlie',
    });

    expect(service.projects().length).toBe(1);
    expect(service.projectExpenses().length).toBe(1);

    // Actualizar nombre
    await service.updateProject(project.id, {
      ...project,
      name: 'Proyecto Renombrado',
    });
    expect(service.projects()[0].name).toBe('Proyecto Renombrado');

    // Eliminar proyecto
    await service.deleteProject(project.id);
    expect(service.projects().length).toBe(0);
    expect(service.projectExpenses().length).toBe(0);
  });

  it('filters activeProjectCategories and removes projects whose endDate has passed', async () => {
    // 1. Proyecto vigente con endDate en el futuro
    await service.addProject({
      name: 'Paseo Futuro',
      budgetAmount: 2_000_000,
      person: 'Compartido',
      icon: '🏖️',
      color: '#3B82F6',
      status: 'activo',
      endDate: '2099-12-31',
    });

    // 2. Proyecto ya finalizado con endDate en el pasado
    await service.addProject({
      name: 'Paseo Pasado',
      budgetAmount: 1_000_000,
      person: 'Compartido',
      icon: '🏖️',
      color: '#10B981',
      status: 'activo',
      endDate: '2020-01-01',
    });

    // 3. Proyecto sin fecha fin (siempre vigente mientras esté activo)
    await service.addProject({
      name: 'Remodelación Casa',
      budgetAmount: 5_000_000,
      person: 'Charlie',
      icon: '🏠',
      color: '#F59E0B',
      status: 'activo',
    });

    // 4. Proyecto completado (no debe salir)
    await service.addProject({
      name: 'Evento Completado',
      budgetAmount: 500_000,
      person: 'Benny',
      icon: '🎉',
      color: '#8B5CF6',
      status: 'completado',
      endDate: '2099-12-31',
    });

    const activeCategories = service.activeProjectCategories();
    const names = activeCategories.map((p) => p.name);

    expect(names).toContain('Paseo Futuro');
    expect(names).toContain('Remodelación Casa');
    expect(names).not.toContain('Paseo Pasado');
    expect(names).not.toContain('Evento Completado');
  });

  it('automatically discounts TC expenses categorized with the project name from the budget', async () => {
    const project = await service.addProject({
      name: 'Paseo San Juan',
      budgetAmount: 3_000_000,
      person: 'Compartido',
      icon: '✈️',
      color: '#3B82F6',
      status: 'activo',
      endDate: '2099-12-31',
    });

    // Obtenemos TcService y agregamos un consumo con categoría = 'Paseo San Juan'
    const tcService = TestBed.inject((await import('../../tc-compartida/data/tc.service')).TcService);
    await tcService.addTcExpense({
      date: '2026-10-27',
      description: 'Hotel Paseo San Juan',
      amount: 800_000,
      person: 'Charlie',
      category: 'Paseo San Juan',
    });

    // Verificamos que el proyecto calcule el gasto de la TC y descuente de su presupuesto
    const metrics = service.getProjectMetrics(project.id);
    expect(metrics.totalExpenses).toBe(800_000);
    expect(metrics.remainingBudget).toBe(2_200_000);
    expect(metrics.isOverBudget).toBe(false);
    expect(metrics.byPerson.Charlie).toBe(800_000);

    // Verificamos que el gasto aparezca en los gastos del proyecto con source = 'tc'
    const allExpenses = service.getAllExpensesForProject(project.id);
    expect(allExpenses.length).toBe(1);
    expect(allExpenses[0].description).toBe('Hotel Paseo San Juan');
    expect(allExpenses[0].source).toBe('tc');
  });

  it('preserves the actual credit card name (e.g. TC Benny) instead of hardcoding TC Compartida', async () => {
    const project = await service.addProject({
      name: 'Viaje Medellin',
      budgetAmount: 2_000_000,
      person: 'Compartido',
      icon: '🏔️',
      color: '#10B981',
      status: 'activo',
    });

    const tcService = TestBed.inject((await import('../../tc-compartida/data/tc.service')).TcService);
    const bennyCard = tcService.addCard({
      name: 'TC Benny',
      bank: 'Bancolombia',
      lastDigits: '8899',
      person: 'Benny',
      themeId: 'ruby-red',
      quota: 3_000_000,
      paymentCategory: 'Compras',
    });

    await tcService.addTcExpense({
      date: '2026-12-08',
      description: 'Tiquetes Medellin',
      amount: 450_000,
      person: 'Benny',
      category: 'Viaje Medellin',
      cardId: bennyCard.id,
    });

    const allExpenses = service.getAllExpensesForProject(project.id);
    expect(allExpenses.length).toBe(1);
    expect(allExpenses[0].source).toBe('tc');
    expect(allExpenses[0].cardName).toBe('TC Benny');
  });

  describe('Rollback optimista ante fallos de Supabase (REQ-UX-01)', () => {
    it('revierte addProject, updateProject y deleteProject cuando Supabase retorna error', async () => {
      const supabase = TestBed.inject((await import('../../../core/services/supabase.service')).SupabaseService);
      const toast = TestBed.inject((await import('../../../core/services/toast.service')).ToastService);
      const toastErrorSpy = vi.spyOn(toast, 'error');

      const initialProject = await service.addProject({
        name: 'Proyecto Base',
        budgetAmount: 1_000_000,
        person: 'Compartido',
        icon: '✈️',
        color: '#3B82F6',
        status: 'activo',
      });
      expect(service.projects().length).toBe(1);

      const originalClient = supabase.client;
      (supabase as unknown as { client: unknown }).client = {
        from: () => ({
          insert: () => ({
            select: () => ({
              single: async () => ({ data: null, error: { message: 'Insert project error' } }),
            }),
          }),
          update: () => ({
            eq: async () => ({ error: { message: 'Update project error' } }),
          }),
          delete: () => ({
            eq: async () => ({ error: { message: 'Delete project error' } }),
          }),
        }),
      };

      try {
        // 1. Fallo en addProject
        await service.addProject({
          name: 'Proyecto Fallido',
          budgetAmount: 500_000,
          person: 'Charlie',
          icon: '🎉',
          color: '#10B981',
          status: 'activo',
        });
        expect(service.projects().length).toBe(1);
        expect(service.projects()[0].name).toBe('Proyecto Base');
        expect(toastErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Insert project error'));

        // 2. Fallo en updateProject
        await service.updateProject(initialProject.id, {
          name: 'Proyecto Editado Fallido',
          budgetAmount: 2_000_000,
          person: 'Compartido',
          icon: '✈️',
          color: '#3B82F6',
          status: 'activo',
        });
        expect(service.projects()[0].name).toBe('Proyecto Base');
        expect(service.projects()[0].budgetAmount).toBe(1_000_000);
        expect(toastErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Update project error'));

        // 3. Fallo en deleteProject
        await service.deleteProject(initialProject.id);
        expect(service.projects().length).toBe(1);
        expect(service.projects()[0].id).toBe(initialProject.id);
        expect(toastErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Delete project error'));
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });

    it('revierte addProjectExpense, updateProjectExpense y deleteProjectExpense cuando Supabase falla o lanza excepción', async () => {
      const supabase = TestBed.inject((await import('../../../core/services/supabase.service')).SupabaseService);
      const toast = TestBed.inject((await import('../../../core/services/toast.service')).ToastService);
      const toastErrorSpy = vi.spyOn(toast, 'error');

      const project = await service.addProject({
        name: 'Viaje Test',
        budgetAmount: 2_000_000,
        person: 'Compartido',
        icon: '✈️',
        color: '#3B82F6',
        status: 'activo',
      });

      const initialExp = await service.addProjectExpense({
        projectId: project.id,
        date: '2026-11-10',
        description: 'Tiquetes',
        amount: 400_000,
        person: 'Charlie',
        category: 'Viajes',
      });
      expect(service.projectExpenses().length).toBe(1);

      const originalClient = supabase.client;
      (supabase as unknown as { client: unknown }).client = {
        from: () => ({
          insert: () => ({
            select: () => ({
              single: async () => {
                throw new Error('Network down');
              },
            }),
          }),
          update: () => ({
            eq: async () => ({ error: { message: 'Update expense RLS error' } }),
          }),
          delete: () => ({
            eq: async () => ({ error: { message: 'Delete expense RLS error' } }),
          }),
        }),
      };

      try {
        // 1. Excepción en addProjectExpense
        await service.addProjectExpense({
          projectId: project.id,
          date: '2026-11-11',
          description: 'Hotel Fallido',
          amount: 300_000,
          person: 'Benny',
          category: 'Hospedaje',
        });
        expect(service.projectExpenses().length).toBe(1);
        expect(toastErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Network down'));

        // 2. Error en updateProjectExpense
        await service.updateProjectExpense(initialExp.id, {
          projectId: project.id,
          date: '2026-11-10',
          description: 'Tiquetes Editados',
          amount: 999_000,
          person: 'Charlie',
          category: 'Viajes',
        });
        expect(service.projectExpenses()[0].description).toBe('Tiquetes');
        expect(service.projectExpenses()[0].amount).toBe(400_000);
        expect(toastErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Update expense RLS error'));

        // 3. Error en deleteProjectExpense
        await service.deleteProjectExpense(initialExp.id);
        expect(service.projectExpenses().length).toBe(1);
        expect(service.projectExpenses()[0].id).toBe(initialExp.id);
        expect(toastErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Delete expense RLS error'));
      } finally {
        (supabase as unknown as { client: unknown }).client = originalClient;
      }
    });
  });
});
