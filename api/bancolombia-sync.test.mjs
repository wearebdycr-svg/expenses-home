import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import bancolombiaSyncHandler from './bancolombia-sync.js';

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: undefined,
    ended: false,
    setHeader(name, value) {
      headers[name] = value;
    },
    getHeader(name) {
      return headers[name];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
}

describe('api/bancolombia-sync.js unit tests', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.BANCOLOMBIA_SYNC_SECRET = 'sync-secret-123';
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key-test';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('fails closed with 500 when BANCOLOMBIA_SYNC_SECRET is missing', async () => {
    delete process.env.BANCOLOMBIA_SYNC_SECRET;
    const res = createMockRes();
    await bancolombiaSyncHandler(
      { method: 'POST', headers: { authorization: 'Bearer sync-secret-123' }, body: {} },
      res,
    );
    assert.equal(res.statusCode, 500);
  });

  it('rejects missing or invalid bearer secret with 401', async () => {
    const resMissing = createMockRes();
    await bancolombiaSyncHandler({ method: 'POST', headers: {}, body: {} }, resMissing);
    assert.equal(resMissing.statusCode, 401);

    const resWrong = createMockRes();
    await bancolombiaSyncHandler(
      { method: 'POST', headers: { authorization: 'Bearer wrong-secret' }, body: {} },
      resWrong,
    );
    assert.equal(resWrong.statusCode, 401);
  });

  it('rejects non-POST methods with 405', async () => {
    const res = createMockRes();
    await bancolombiaSyncHandler(
      { method: 'GET', headers: { authorization: 'Bearer sync-secret-123' } },
      res,
    );
    assert.equal(res.statusCode, 405);
  });

  it('rejects disallowed targetTable with 400', async () => {
    const res = createMockRes();
    await bancolombiaSyncHandler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer sync-secret-123' },
        body: {
          targetTable: 'app_users',
          record: { date: '2026-11-30', person: 'Charlie', description: 'Test', amount: 10000 },
        },
      },
      res,
    );
    assert.equal(res.statusCode, 400);
  });

  it('returns 200 duplicate=true without inserting when matching transaction already exists', async () => {
    let insertCalled = false;
    const mockSupabase = {
      from() {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    limit: async () => ({
                      data: [{ id: 'existing-1', amount: 45000 }],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
          insert: () => {
            insertCalled = true;
            return { select: () => ({ single: async () => ({ data: null, error: null }) }) };
          },
        };
      },
    };

    const res = createMockRes();
    await bancolombiaSyncHandler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer sync-secret-123' },
        body: {
          targetTable: 'expenses',
          record: {
            date: '2026-11-30',
            person: 'Charlie',
            category: 'Mercado',
            description: 'Compra D1',
            amount: 45000,
          },
        },
      },
      res,
      { createSupabaseClient: () => mockSupabase },
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.duplicate, true);
    assert.equal(insertCalled, false);
  });

  it('inserts new transaction via service_role client and returns 201 duplicate=false', async () => {
    let insertedPayload = null;
    const mockSupabase = {
      from() {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    limit: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
            }),
          }),
          insert: (rows) => {
            insertedPayload = rows[0];
            return {
              select: () => ({
                single: async () => ({
                  data: { id: 'new-uuid-1', ...rows[0] },
                  error: null,
                }),
              }),
            };
          },
        };
      },
    };

    const res = createMockRes();
    await bancolombiaSyncHandler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer sync-secret-123' },
        body: {
          targetTable: 'tc_expenses',
          record: {
            date: '2026-11-30',
            person: 'Compartido',
            category: 'General',
            description: 'Uber Eats',
            amount: 32000,
          },
        },
      },
      res,
      { createSupabaseClient: () => mockSupabase },
    );

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.duplicate, false);
    assert.equal(res.body.table, 'tc_expenses');
    assert.deepEqual(insertedPayload, {
      date: '2026-11-30',
      person: 'Compartido',
      category: 'General',
      description: 'Uber Eats',
      amount: 32000,
    });
  });

  it('preserves currency, amount_usd and exchange_rate for USD tc_expenses', async () => {
    let insertedPayload = null;
    const mockSupabase = {
      from() {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    limit: async () => ({ data: [], error: null }),
                  }),
                }),
              }),
            }),
          }),
          insert: (rows) => {
            insertedPayload = rows[0];
            return {
              select: () => ({
                single: async () => ({
                  data: { id: 'new-usd-1', ...rows[0] },
                  error: null,
                }),
              }),
            };
          },
        };
      },
    };

    const res = createMockRes();
    await bancolombiaSyncHandler(
      {
        method: 'POST',
        headers: { authorization: 'Bearer sync-secret-123' },
        body: {
          targetTable: 'tc_expenses',
          record: {
            date: '2026-12-01',
            person: 'Compartido',
            category: 'Compras',
            description: 'Amazon',
            amount: 63100,
            currency: 'USD',
            amount_usd: 15.5,
            exchange_rate: 4070.97,
          },
        },
      },
      res,
      { createSupabaseClient: () => mockSupabase },
    );

    assert.equal(res.statusCode, 201);
    assert.deepEqual(insertedPayload, {
      date: '2026-12-01',
      person: 'Compartido',
      category: 'Compras',
      description: 'Amazon',
      amount: 63100,
      currency: 'USD',
      amount_usd: 15.5,
      exchange_rate: 4070.97,
    });
  });
});
