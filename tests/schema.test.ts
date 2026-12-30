import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');

const EXPECTED_TABLES = [
  'profiles',
  'user_preferences',
  'dashboard_preferences',
  'accounts',
  'categories',
  'transactions',
  'account_reconciliations',
  'attachments',
  'salary_periods',
  'daily_earnings',
  'payout_records',
  'legacy_carries',
  'legacy_adjustments',
  'liabilities',
  'liability_payments',
  'commitments',
  'budgets',
  'budget_categories',
  'savings_goals',
  'savings_contributions',
  'recurring_rules',
  'reminders',
  'audit_logs',
] as const;

const EXPECTED_RPCS = [
  'create_transaction_entry',
  'create_internal_transfer',
  'record_debt_repayment',
  'adjust_legacy_carry',
  'record_payout_and_reconcile',
  'void_transaction',
] as const;

describe('Phase 1 Database Schema & Security Invariants', () => {
  const schemaSql = readFileSync(path.join(MIGRATIONS_DIR, '0001_initial_schema.sql'), 'utf8');
  const rlsSql = readFileSync(path.join(MIGRATIONS_DIR, '0002_rls_and_storage.sql'), 'utf8');
  const rpcSql = readFileSync(path.join(MIGRATIONS_DIR, '0003_financial_rpcs_and_views.sql'), 'utf8');
  const resetSql = readFileSync(
    path.join(MIGRATIONS_DIR, '0005_account_reset_and_delete.sql'),
    'utf8'
  );

  it('defines all 23 relational tables', () => {
    for (const table of EXPECTED_TABLES) {
      expect(schemaSql).toMatch(new RegExp(`CREATE TABLE public\\.${table}\\b`, 'i'));
    }
  });

  it('stores all monetary amounts as bigint paise rather than float/double', () => {
    expect(schemaSql).toContain('opening_balance_paise bigint');
    expect(schemaSql).toContain('amount_paise bigint');
    expect(schemaSql).toContain('outstanding_paise bigint');
    expect(schemaSql).toContain('net_received_paise bigint');
    expect(schemaSql).not.toMatch(/\b(float|double precision|real)\b/i);
  });

  it('enables Row Level Security on all 23 tables', () => {
    for (const table of EXPECTED_TABLES) {
      expect(rlsSql).toMatch(
        new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`, 'i')
      );
    }
  });

  it('keeps audit_logs and posted ledger tables protected against DELETE in RLS', () => {
    expect(rlsSql).not.toMatch(/CREATE POLICY.*ON public\.audit_logs FOR (UPDATE|DELETE)/i);
    expect(rlsSql).not.toMatch(/CREATE POLICY.*ON public\.transactions FOR DELETE/i);
    expect(rlsSql).not.toMatch(/CREATE POLICY.*ON public\.legacy_adjustments FOR (UPDATE|DELETE)/i);
  });

  it('defines all atomic financial RPCs and derived balance view', () => {
    expect(rpcSql).toMatch(/CREATE OR REPLACE VIEW public\.account_balances_v/i);
    expect(rpcSql).toContain('security_invoker = true');
    for (const fn of EXPECTED_RPCS) {
      expect(rpcSql).toMatch(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\(`, 'i'));
    }
  });

  it('defines guarded fresh-start reset and self-service account deletion RPCs', () => {
    expect(resetSql).toMatch(/CREATE OR REPLACE FUNCTION public\.reset_user_financial_data\(/i);
    expect(resetSql).toMatch(/CREATE OR REPLACE FUNCTION public\.delete_own_user_account\(/i);
    expect(resetSql).toMatch(
      /REVOKE ALL ON FUNCTION public\._purge_user_financial_records\(uuid\) FROM PUBLIC, anon, authenticated/i
    );
    expect(resetSql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.reset_user_financial_data\(text\) TO authenticated/i
    );
    expect(resetSql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.delete_own_user_account\(text\) TO authenticated/i
    );
  });

  it('never references Supabase service_role key in src/', () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else srcFiles.push(full);
      }
    };
    walk(path.join(ROOT, 'src'));

    for (const file of srcFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content.toLowerCase()).not.toContain('service_role');
    }
  });
});
