import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { simulateDebtRepayment } from '@/domain/finance';

const ROOT = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');

describe('Mandatory Test 13: Concurrent Updates & Atomic Locking', () => {
  it('prevents balance/liability corruption when two simultaneous repayment operations race', async () => {
    // Simulates PostgreSQL row-level mutex (`SELECT ... FOR UPDATE`) around debt state
    let locked = false;
    const queue: Array<() => void> = [];
    const acquireLock = async () => {
      if (!locked) {
        locked = true;
        return;
      }
      await new Promise<void>((resolve) => queue.push(resolve));
    };
    const releaseLock = () => {
      const next = queue.shift();
      if (next) next();
      else locked = false;
    };

    const state = {
      accountBalancePaise: 150_000, // ₹1,500
      legacyOutstandingPaise: 70_000, // ₹700
      processedKeys: new Set<string>(),
    };

    const runRepayment = async (amountPaise: number, idempotencyKey: string) => {
      await acquireLock();
      try {
        // Artificial micro-delay to emulate async I/O inside a serialized critical section
        await Promise.resolve();
        const res = simulateDebtRepayment({
          accountBalancePaise: state.accountBalancePaise,
          debtOutstandingPaise: state.legacyOutstandingPaise,
          amountPaise,
          idempotencyKey,
          processedIdempotencyKeys: state.processedKeys,
        });
        if (!res.deduplicated) {
          state.accountBalancePaise = res.nextAccountBalancePaise;
          state.legacyOutstandingPaise = res.nextDebtOutstandingPaise;
          state.processedKeys.add(idempotencyKey);
        }
        return res;
      } finally {
        releaseLock();
      }
    };

    // Launch two simultaneous ₹500 repayments against a ₹700 legacy balance:
    // First succeeds (leaving ₹200); second MUST fail rather than corrupting outstanding < 0.
    const results = await Promise.allSettled([
      runRepayment(50_000, 'concurrent-1'),
      runRepayment(50_000, 'concurrent-2'),
    ]);

    const fulfilledCount = results.filter((r) => r.status === 'fulfilled').length;
    const rejectedCount = results.filter((r) => r.status === 'rejected').length;

    expect(fulfilledCount).toBe(1);
    expect(rejectedCount).toBe(1);
    expect(state.accountBalancePaise).toBe(100_000); // ₹1,000
    expect(state.legacyOutstandingPaise).toBe(20_000); // ₹200 (never negative)
  });

  it('verifies PostgreSQL RPCs enforce FOR UPDATE row locks and deadlock-safe ordering', () => {
    const rpcSql = readFileSync(
      path.join(MIGRATIONS_DIR, '0003_financial_rpcs_and_views.sql'),
      'utf8'
    );
    expect(rpcSql).toContain('FOR UPDATE');
    expect(rpcSql).toContain('LEAST(p_from_account_id, p_to_account_id)');
    expect(rpcSql).toContain('GREATEST(p_from_account_id, p_to_account_id)');
    expect(rpcSql).toContain('idempotency_key');
  });
});

describe('Mandatory Test 14: Row Level Security (RLS) Policy Verification', () => {
  const rlsSql = readFileSync(path.join(MIGRATIONS_DIR, '0002_rls_and_storage.sql'), 'utf8');

  it('contains zero permissive USING (true) or WITH CHECK (true) RLS bypasses', () => {
    expect(rlsSql).not.toMatch(/USING\s*\(\s*true\s*\)/i);
    expect(rlsSql).not.toMatch(/WITH\s+CHECK\s*\(\s*true\s*\)/i);
  });

  it('enforces auth.uid() ownership across all user tables and private receipts storage', () => {
    const policyStatements = rlsSql
      .split(';')
      .map((stmt) => stmt.trim())
      .filter((stmt) => /\bCREATE\s+POLICY\b/i.test(stmt));

    expect(policyStatements.length).toBeGreaterThanOrEqual(25);
    for (const statement of policyStatements) {
      expect(statement).toMatch(/auth\.uid\(\)/i);
    }

    expect(rlsSql).toContain("bucket_id = 'receipts'");
    expect(rlsSql).toContain('storage.foldername(name)');
  });
});
