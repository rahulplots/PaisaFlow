import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Landmark, ShieldAlert } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { getErrorMessage } from '@/lib/errors';
import { requireSupabaseClient } from '@/services/supabase/client';

/**
 * Initial setup wizard for new accounts.
 * Allows user to configure their primary bank account, opening balance,
 * optional provisional Legacy Carry (default ₹700, editable anytime), and TDS preference.
 */
export function OnboardingPage() {
  const { user, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [accountName, setAccountName] = useState('Primary Bank Account');
  const [openingBalanceInr, setOpeningBalanceInr] = useState('0');
  const [includeProvisionalLegacy, setIncludeProvisionalLegacy] = useState(true);
  const [legacyAmountInr, setLegacyAmountInr] = useState('700');
  const [tdsPercent, setTdsPercent] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const toPaise = (inrText: string): number => {
    const parsed = Number(inrText);
    if (!Number.isFinite(parsed) || parsed < 0) return NaN;
    return Math.round(parsed * 100);
  };

  const handleCompleteSetup = async (event: FormEvent) => {
    event.preventDefault();
    if (!user) return;

    const openingPaise = toPaise(openingBalanceInr);
    const legacyPaise = includeProvisionalLegacy ? toPaise(legacyAmountInr) : 0;
    const tdsBps = Math.round(Number(tdsPercent) * 100);

    if (Number.isNaN(openingPaise)) {
      setErrorMessage('Opening balance must be a valid non-negative INR amount.');
      return;
    }
    if (includeProvisionalLegacy && (Number.isNaN(legacyPaise) || legacyPaise <= 0)) {
      setErrorMessage('Provisional legacy carry amount must be positive, or uncheck it to skip.');
      return;
    }
    if (!Number.isFinite(tdsBps) || tdsBps < 0 || tdsBps > 5000) {
      setErrorMessage('TDS percentage must be between 0% and 50%.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const client = requireSupabaseClient();

      const { error: accError } = await client.from('accounts').insert({
        user_id: user.id,
        name: accountName.trim() || 'Primary Bank Account',
        account_type: 'bank',
        opening_balance_paise: openingPaise,
        is_default: true,
      });
      if (accError) throw accError;

      if (includeProvisionalLegacy && legacyPaise > 0) {
        const { error: legacyError } = await client.from('legacy_carries').insert({
          user_id: user.id,
          title: 'Initial Provisional Legacy Carry',
          category: 'historical_debt',
          initial_amount_paise: legacyPaise,
          outstanding_paise: legacyPaise,
          is_provisional: true,
          is_included_in_planning: false,
          notes: 'Initial provisional estimate configured during onboarding. Editable anytime.',
        });
        if (legacyError) throw legacyError;
      }

      const { error: prefError } = await client
        .from('user_preferences')
        .upsert({ user_id: user.id, default_tds_bps: tdsBps }, { onConflict: 'user_id' });
      if (prefError) throw prefError;

      const { error: profileError } = await client
        .from('profiles')
        .upsert(
          {
            id: user.id,
            display_name:
              (user.user_metadata?.display_name as string | undefined)?.trim() ||
              user.email?.split('@')[0] ||
              'PaisaFlow User',
            onboarding_completed: true,
          },
          { onConflict: 'id' }
        );
      if (profileError) throw profileError;

      await refreshProfile();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setErrorMessage(getErrorMessage(err, 'Failed to save initial setup.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-xl space-y-6 rounded-xl border border-border bg-card p-8 shadow-lg">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-primary">
            <Landmark className="h-5 w-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">Initial Financial Setup</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Configure your starting baseline</h1>
          <p className="text-sm text-muted-foreground">
            These values initialize your database records and can be modified anytime in Accounts, Legacy Carry, or Settings.
          </p>
        </div>

        {errorMessage && (
          <div role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-red-300">
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleCompleteSetup} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="accountName" className="text-sm font-medium">
                Primary Bank Account Name
              </label>
              <input
                id="accountName"
                type="text"
                required
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="openingBalance" className="text-sm font-medium">
                Current Bank Balance (₹)
              </label>
              <input
                id="openingBalance"
                type="number"
                step="0.01"
                min="0"
                required
                value={openingBalanceInr}
                onChange={(e) => setOpeningBalanceInr(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/40 p-4 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={includeProvisionalLegacy}
                onChange={(e) => setIncludeProvisionalLegacy(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-input accent-primary"
              />
              <div className="space-y-1">
                <span className="text-sm font-medium">Track previous unpaid obligations (Legacy Carry)</span>
                <p className="text-xs text-muted-foreground">
                  Kept strictly separate from your Actual Bank Balance unless you explicitly schedule a repayment commitment.
                </p>
              </div>
            </label>

            {includeProvisionalLegacy && (
              <div className="space-y-1.5 pl-7">
                <label htmlFor="legacyAmount" className="text-xs font-medium text-muted-foreground">
                  Provisional Legacy Carry Amount (₹)
                </label>
                <input
                  id="legacyAmount"
                  type="number"
                  step="0.01"
                  min="1"
                  value={legacyAmountInr}
                  onChange={(e) => setLegacyAmountInr(e.target.value)}
                  className="w-full max-w-xs rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
                />
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tdsPercent" className="text-sm font-medium">
              Default Payout TDS Estimate (%)
            </label>
            <input
              id="tdsPercent"
              type="number"
              step="0.1"
              min="0"
              max="50"
              value={tdsPercent}
              onChange={(e) => setTdsPercent(e.target.value)}
              className="w-full max-w-xs rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums outline-none focus:border-primary"
            />
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldAlert className="h-3.5 w-3.5" />
              Suggested initial value is 1%; verify actual platform deductions when reconciling payouts.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {submitting ? 'Saving baseline...' : 'Save & Continue to PaisaFlow'}
          </button>
        </form>
      </div>
    </div>
  );
}
