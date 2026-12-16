import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Database, Download, Palette, Plus, Save, Sliders, Tag } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { usePreferences, type AppPreferences } from '@/contexts/PreferencesContext';
import { useToast } from '@/contexts/ToastContext';
import { getErrorMessage } from '@/lib/errors';
import { formatInr, parseInrToPaise, type WeekStartDay } from '@/domain/finance';
import { useDashboardData, useInvalidateFinanceQueries } from '@/hooks/useFinanceData';
import { triggerBrowserDownload } from '@/services/reports';
import { requireSupabaseClient } from '@/services/supabase/client';
import { fetchReportDatabaseSource } from '@/services/supabase/reportsService';
import type { CategoryKind, TdsBasis } from '@/types/database';

export function SettingsPage() {
  const { user, profile, refreshProfile } = useAuth();
  const { preferences, updatePreferences } = usePreferences();
  const { pushToast } = useToast();
  const data = useDashboardData();
  const invalidateFinance = useInvalidateFinanceQueries();

  const [displayName, setDisplayName] = useState(profile?.display_name ?? '');
  const [lowBalanceInr, setLowBalanceInr] = useState(
    String(preferences.reminderSettings.low_balance_threshold_paise / 100)
  );
  const [tdsPercentText, setTdsPercentText] = useState(String(preferences.defaultTdsBps / 100));
  const [savingPref, setSavingPref] = useState(false);

  const [newCatName, setNewCatName] = useState('');
  const [newCatKind, setNewCatKind] = useState<CategoryKind>('expense');
  const [creatingCat, setCreatingCat] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);

  const handleExportFullBackup = async () => {
    if (!user) return;
    setExportingBackup(true);
    try {
      const dbSource = await fetchReportDatabaseSource();
      const payload = {
        exportedAt: new Date().toISOString(),
        app: 'PaisaFlow',
        version: '1.0',
        userId: user.id,
        profile,
        preferences,
        data: dbSource,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8;',
      });
      triggerBrowserDownload(blob, `paisaflow-backup-${new Date().toISOString().slice(0, 10)}.json`);
      pushToast({
        variant: 'success',
        title: 'Full JSON backup downloaded',
        description: `Included ${dbSource.transactions.length} transactions and all financial tables.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Backup export failed',
        description: err instanceof Error ? err.message : 'Unable to export records.',
      });
    } finally {
      setExportingBackup(false);
    }
  };

  const handleSaveProfileAndFinancial = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;

    let lowBalancePaise: number;
    try {
      lowBalancePaise = parseInrToPaise(lowBalanceInr, { allowNegative: false, allowZero: true });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Invalid low balance threshold',
        description: err instanceof Error ? err.message : 'Enter a valid INR amount.',
      });
      return;
    }

    const tdsBps = Math.round(Number(tdsPercentText) * 100);
    if (!Number.isFinite(tdsBps) || tdsBps < 0 || tdsBps > 5000) {
      pushToast({
        variant: 'error',
        title: 'Invalid TDS percentage',
        description: 'TDS percentage must be between 0% and 50%.',
      });
      return;
    }

    setSavingPref(true);
    try {
      if (displayName.trim()) {
        const client = requireSupabaseClient();
        const { error } = await client
          .from('profiles')
          .upsert({ id: user.id, display_name: displayName.trim() }, { onConflict: 'id' });
        if (error) throw error;
        await refreshProfile();
      }

      await updatePreferences({
        defaultTdsBps: tdsBps,
        reminderSettings: {
          ...preferences.reminderSettings,
          low_balance_threshold_paise: lowBalancePaise,
        },
      });

      pushToast({
        variant: 'success',
        title: 'Settings saved',
        description: 'Preferences and profile updated in database.',
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Failed to save settings',
        description: getErrorMessage(err, 'Unexpected error.'),
      });
    } finally {
      setSavingPref(false);
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !newCatName.trim()) return;

    setCreatingCat(true);
    try {
      const client = requireSupabaseClient();
      const { error } = await client.from('categories').insert({
        user_id: user.id,
        name: newCatName.trim(),
        kind: newCatKind,
        is_system: false,
      });
      if (error) throw error;
      setNewCatName('');
      await invalidateFinance();
      pushToast({
        variant: 'success',
        title: 'Category added',
        description: `${newCatName.trim()} (${newCatKind}) is now available.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Could not add category',
        description: getErrorMessage(err, 'Check for duplicate name.'),
      });
    } finally {
      setCreatingCat(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings & Personalization</h1>
        <p className="text-xs text-muted-foreground">
          Customize appearance, financial calculation defaults, categories, and optional alerts.
        </p>
      </div>

      {/* Appearance */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Appearance & Density</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor="pref-theme" className="text-xs font-medium text-muted-foreground">
              Theme
            </label>
            <select
              id="pref-theme"
              value={preferences.theme}
              onChange={(e) =>
                void updatePreferences({ theme: e.target.value as AppPreferences['theme'] })
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
              <option value="system">System</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-accent" className="text-xs font-medium text-muted-foreground">
              Accent Color
            </label>
            <select
              id="pref-accent"
              value={preferences.accentColor}
              onChange={(e) =>
                void updatePreferences({
                  accentColor: e.target.value as AppPreferences['accentColor'],
                })
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="emerald">Emerald (Default)</option>
              <option value="teal">Teal</option>
              <option value="blue">Blue</option>
              <option value="amber">Amber</option>
              <option value="violet">Violet</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-density" className="text-xs font-medium text-muted-foreground">
              Display Density
            </label>
            <select
              id="pref-density"
              value={preferences.density}
              onChange={(e) =>
                void updatePreferences({ density: e.target.value as AppPreferences['density'] })
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </div>
        </div>
      </section>

      {/* Financial & Profile Defaults */}
      <form
        onSubmit={handleSaveProfileAndFinancial}
        className="rounded-xl border border-border bg-card p-6 space-y-5"
      >
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Profile & Financial Calculation Rules</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="pref-name" className="text-xs font-medium text-muted-foreground">
              Display Name
            </label>
            <input
              id="pref-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-week-start" className="text-xs font-medium text-muted-foreground">
              Weekly Start Day
            </label>
            <select
              id="pref-week-start"
              value={preferences.weekStartDay}
              onChange={(e) =>
                void updatePreferences({ weekStartDay: e.target.value as WeekStartDay })
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="monday">Monday</option>
              <option value="sunday">Sunday</option>
              <option value="saturday">Saturday</option>
              <option value="tuesday">Tuesday</option>
              <option value="wednesday">Wednesday</option>
              <option value="thursday">Thursday</option>
              <option value="friday">Friday</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-default-range" className="text-xs font-medium text-muted-foreground">
              Default Dashboard Range
            </label>
            <select
              id="pref-default-range"
              value={preferences.defaultDateRange}
              onChange={(e) =>
                void updatePreferences({
                  defaultDateRange: e.target.value as AppPreferences['defaultDateRange'],
                })
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="today">Daily (Today)</option>
              <option value="this_week">Weekly</option>
              <option value="this_month">Monthly</option>
              <option value="this_year">Yearly</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-tds-basis" className="text-xs font-medium text-muted-foreground">
              Default TDS Calculation Basis
            </label>
            <select
              id="pref-tds-basis"
              value={preferences.defaultTdsBasis}
              onChange={(e) =>
                void updatePreferences({ defaultTdsBasis: e.target.value as TdsBasis })
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="gross_plus_incentives">Gross Earnings + Incentives</option>
              <option value="gross_only">Gross Earnings Only</option>
              <option value="net_after_deductions">Net After Other Deductions</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-tds-pct" className="text-xs font-medium text-muted-foreground">
              Default TDS Percentage (%)
            </label>
            <input
              id="pref-tds-pct"
              type="number"
              step="0.1"
              min="0"
              max="50"
              value={tdsPercentText}
              onChange={(e) => setTdsPercentText(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-low-bal" className="text-xs font-medium text-muted-foreground">
              Low Balance Alert Threshold (₹)
            </label>
            <input
              id="pref-low-bal"
              type="number"
              step="1"
              min="0"
              value={lowBalanceInr}
              onChange={(e) => setLowBalanceInr(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-1">
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.showPaise}
              onChange={(e) => void updatePreferences({ showPaise: e.target.checked })}
              className="h-4 w-4 accent-primary"
            />
            Show paise decimals ({formatInr(123456, { showPaise: preferences.showPaise })})
          </label>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.currencyFormat === 'indian_grouped'}
              onChange={(e) =>
                void updatePreferences({
                  currencyFormat: e.target.checked ? 'indian_grouped' : 'standard',
                })
              }
              className="h-4 w-4 accent-primary"
            />
            Use Indian Lakh/Crore comma grouping
          </label>
        </div>

        {/* Automation Reminder Toggles */}
        <div className="border-t border-border pt-4 space-y-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Optional Reminders & Threshold Alerts
            </h3>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(
              [
                ['daily_log', 'Daily transaction log reminder'],
                ['weekly_summary', 'Weekly financial summary'],
                ['payment_due', 'Payment & EMI due reminders'],
                ['payout_expected', 'Expected payout reminders'],
                ['budget_threshold', 'Budget threshold warnings'],
                ['low_balance', 'Low balance warnings'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(preferences.reminderSettings[key])}
                  onChange={(e) =>
                    void updatePreferences({
                      reminderSettings: {
                        ...preferences.reminderSettings,
                        [key]: e.target.checked,
                      },
                    })
                  }
                  className="h-4 w-4 accent-primary"
                />
                {label}
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPref}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {savingPref ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Custom Categories */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Tag className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Custom Income & Expense Categories</h2>
        </div>

        <form onSubmit={handleAddCategory} className="flex flex-wrap gap-2">
          <input
            type="text"
            required
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="New category name (e.g. Helmet / Gear)"
            className="flex-1 min-w-[200px] rounded-lg border border-input bg-background px-3 py-2 text-sm"
          />
          <select
            value={newCatKind}
            onChange={(e) => setNewCatKind(e.target.value as CategoryKind)}
            className="rounded-lg border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="expense">Expense</option>
            <option value="income">Income</option>
            <option value="repayment">Repayment</option>
          </select>
          <button
            type="submit"
            disabled={creatingCat}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Category
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          {data.categories.map((cat) => (
            <span
              key={cat.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs"
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: cat.color_hex }}
              />
              <span>{cat.name}</span>
              <span className="text-[10px] text-muted-foreground">({cat.kind})</span>
            </span>
          ))}
        </div>
      </section>

      {/* Data Management & Full Backup */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Data Management & Backup</h2>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          All financial records are stored in PostgreSQL with append-only audit logs. Posted transactions
          are voided rather than permanently erased to preserve reconciliation integrity. Export a complete
          machine-readable JSON archive of all your financial tables or generate formatted PDF/Excel/CSV
          reports anytime.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleExportFullBackup()}
            disabled={exportingBackup}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingBackup ? 'Exporting Backup...' : 'Download Full JSON Backup'}
          </button>
          <Link
            to="/reports"
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-xs font-medium hover:bg-muted"
          >
            Open Reports Centre (PDF / Excel / CSV) →
          </Link>
        </div>
      </section>
    </div>
  );
}
