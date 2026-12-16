import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/services/supabase/client';
import type { DashboardWidgetConfig, TdsBasis, UserPreferencesRow } from '@/types/database';
import type { WeekStartDay } from '@/domain/finance';

export const DEFAULT_DASHBOARD_WIDGETS: DashboardWidgetConfig[] = [
  { id: 'actual_balance', visible: true, order: 1, chartType: 'stat' },
  { id: 'safe_to_spend', visible: true, order: 2, chartType: 'stat' },
  { id: 'active_commitments', visible: true, order: 3, chartType: 'stat' },
  { id: 'legacy_outstanding', visible: true, order: 4, chartType: 'stat' },
  { id: 'income_vs_expense', visible: true, order: 5, chartType: 'bar' },
  { id: 'daily_spending', visible: true, order: 6, chartType: 'area' },
  { id: 'weekly_earnings', visible: true, order: 7, chartType: 'bar' },
  { id: 'category_spending', visible: true, order: 8, chartType: 'donut' },
  { id: 'payout_comparison', visible: true, order: 9, chartType: 'bar' },
  { id: 'debt_progress', visible: true, order: 10, chartType: 'progress' },
  { id: 'savings_progress', visible: true, order: 11, chartType: 'progress' },
  { id: 'upcoming_payments', visible: true, order: 12, chartType: 'list' },
];

export interface ReminderSettings {
  daily_log: boolean;
  weekly_summary: boolean;
  payment_due: boolean;
  payout_expected: boolean;
  budget_threshold: boolean;
  low_balance: boolean;
  low_balance_threshold_paise: number;
}

export interface AppPreferences {
  theme: 'dark' | 'light' | 'system';
  accentColor: 'emerald' | 'teal' | 'blue' | 'amber' | 'violet';
  density: 'comfortable' | 'compact';
  weekStartDay: WeekStartDay;
  defaultDateRange: 'today' | 'this_week' | 'this_month' | 'last_30_days' | 'this_year';
  currencyFormat: 'indian_grouped' | 'standard';
  showPaise: boolean;
  defaultTdsBps: number;
  defaultTdsBasis: TdsBasis;
  reminderSettings: ReminderSettings;
}

export interface DashboardLayoutPreferences {
  layoutPreset: 'standard' | 'compact' | 'cashflow_focus';
  widgets: DashboardWidgetConfig[];
}

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'dark',
  accentColor: 'emerald',
  density: 'comfortable',
  weekStartDay: 'monday',
  defaultDateRange: 'this_week',
  currencyFormat: 'indian_grouped',
  showPaise: true,
  defaultTdsBps: 100,
  defaultTdsBasis: 'gross_plus_incentives',
  reminderSettings: {
    daily_log: false,
    weekly_summary: false,
    payment_due: true,
    payout_expected: true,
    budget_threshold: true,
    low_balance: true,
    low_balance_threshold_paise: 50_000,
  },
};

const DEFAULT_DASHBOARD_LAYOUT: DashboardLayoutPreferences = {
  layoutPreset: 'standard',
  widgets: DEFAULT_DASHBOARD_WIDGETS,
};

const ACCENT_HSL: Record<AppPreferences['accentColor'], { primary: string; ring: string }> = {
  emerald: { primary: '158 64% 44%', ring: '158 64% 44%' },
  teal: { primary: '173 66% 40%', ring: '173 66% 40%' },
  blue: { primary: '217 85% 58%', ring: '217 85% 58%' },
  amber: { primary: '38 92% 50%', ring: '38 92% 50%' },
  violet: { primary: '262 80% 62%', ring: '262 80% 62%' },
};

interface PreferencesContextValue {
  preferences: AppPreferences;
  dashboardLayout: DashboardLayoutPreferences;
  loading: boolean;
  updatePreferences: (patch: Partial<AppPreferences>) => Promise<void>;
  updateDashboardLayout: (next: DashboardLayoutPreferences) => Promise<void>;
}

const PreferencesContext = createContext<PreferencesContextValue | undefined>(undefined);

function mergeWidgets(raw: unknown): DashboardWidgetConfig[] {
  if (!Array.isArray(raw)) return DEFAULT_DASHBOARD_WIDGETS;
  const parsed = raw.filter(
    (item): item is DashboardWidgetConfig =>
      Boolean(item && typeof item === 'object' && 'id' in item)
  );
  const existingIds = new Set(parsed.map((w) => w.id));
  const missing = DEFAULT_DASHBOARD_WIDGETS.filter((w) => !existingIds.has(w.id));
  return [...parsed, ...missing].sort((a, b) => a.order - b.order);
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [preferences, setPreferences] = useState<AppPreferences>(DEFAULT_PREFERENCES);
  const [dashboardLayout, setDashboardLayout] =
    useState<DashboardLayoutPreferences>(DEFAULT_DASHBOARD_LAYOUT);
  const [loading, setLoading] = useState(false);

  // Load persisted preferences from Supabase
  useEffect(() => {
    if (!user || !supabase) {
      setPreferences(DEFAULT_PREFERENCES);
      setDashboardLayout(DEFAULT_DASHBOARD_LAYOUT);
      return;
    }

    let cancelled = false;
    setLoading(true);

    Promise.all([
      supabase.from('user_preferences').select('*').eq('user_id', user.id).maybeSingle<UserPreferencesRow>(),
      supabase.from('dashboard_preferences').select('*').eq('user_id', user.id).maybeSingle(),
    ])
      .then(([prefRes, dashRes]) => {
        if (cancelled) return;
        if (prefRes.data) {
          const row = prefRes.data;
          const reminders =
            row.reminder_settings && typeof row.reminder_settings === 'object'
              ? { ...DEFAULT_PREFERENCES.reminderSettings, ...(row.reminder_settings as Partial<ReminderSettings>) }
              : DEFAULT_PREFERENCES.reminderSettings;

          setPreferences({
            theme: row.theme,
            accentColor: row.accent_color,
            density: row.density,
            weekStartDay: row.week_start_day,
            defaultDateRange: row.default_date_range,
            currencyFormat: row.currency_format,
            showPaise: row.show_paise,
            defaultTdsBps: row.default_tds_bps,
            defaultTdsBasis: row.default_tds_basis,
            reminderSettings: reminders,
          });
        }

        if (dashRes.data) {
          setDashboardLayout({
            layoutPreset:
              (dashRes.data.layout_preset as DashboardLayoutPreferences['layoutPreset']) ?? 'standard',
            widgets: mergeWidgets(dashRes.data.widgets),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  // Apply theme, accent color, and density to document root
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark =
        preferences.theme === 'dark' || (preferences.theme === 'system' && prefersDark);
      root.classList.toggle('dark', isDark);
    };

    applyTheme();
    const accent = ACCENT_HSL[preferences.accentColor] ?? ACCENT_HSL.emerald;
    root.style.setProperty('--primary', accent.primary);
    root.style.setProperty('--ring', accent.ring);
    root.dataset.density = preferences.density;

    if (preferences.theme === 'system' && typeof window.matchMedia === 'function') {
      const media = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => applyTheme();
      media.addEventListener('change', handler);
      return () => media.removeEventListener('change', handler);
    }
  }, [preferences.theme, preferences.accentColor, preferences.density]);

  const updatePreferences = async (patch: Partial<AppPreferences>) => {
    const next: AppPreferences = {
      ...preferences,
      ...patch,
      reminderSettings: patch.reminderSettings
        ? { ...preferences.reminderSettings, ...patch.reminderSettings }
        : preferences.reminderSettings,
    };
    setPreferences(next);

    if (!user || !supabase) return;

    const { error } = await supabase
      .from('user_preferences')
      .update({
        theme: next.theme,
        accent_color: next.accentColor,
        density: next.density,
        week_start_day: next.weekStartDay,
        default_date_range: next.defaultDateRange,
        currency_format: next.currencyFormat,
        show_paise: next.showPaise,
        default_tds_bps: next.defaultTdsBps,
        default_tds_basis: next.defaultTdsBasis,
        reminder_settings: next.reminderSettings,
      })
      .eq('user_id', user.id);

    if (error) throw error;
  };

  const updateDashboardLayout = async (next: DashboardLayoutPreferences) => {
    setDashboardLayout(next);
    if (!user || !supabase) return;

    const { error } = await supabase
      .from('dashboard_preferences')
      .update({
        layout_preset: next.layoutPreset,
        widgets: next.widgets,
      })
      .eq('user_id', user.id);

    if (error) throw error;
  };

  return (
    <PreferencesContext.Provider
      value={{
        preferences,
        dashboardLayout,
        loading,
        updatePreferences,
        updateDashboardLayout,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return ctx;
}
