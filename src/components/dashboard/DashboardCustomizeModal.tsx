import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import {
  DEFAULT_DASHBOARD_WIDGETS,
  type DashboardLayoutPreferences,
} from '@/contexts/PreferencesContext';
import type { DashboardWidgetConfig } from '@/types/database';

const WIDGET_LABELS: Record<DashboardWidgetConfig['id'], string> = {
  actual_balance: 'Actual Bank Balance Card',
  safe_to_spend: 'Safe-to-Spend Card',
  active_commitments: 'Active Commitments Card',
  legacy_outstanding: 'Legacy Outstanding Card',
  income_vs_expense: 'Income vs Expenses Chart',
  daily_spending: 'Daily Spending Trend Chart',
  weekly_earnings: 'Weekly Gig Earnings Chart',
  category_spending: 'Category-wise Spending Chart',
  payout_comparison: 'Expected vs Actual Payout Chart',
  debt_progress: 'Debt & Legacy Repayment Progress',
  savings_progress: 'Savings Goals Progress',
  upcoming_payments: 'Upcoming Payments & Reminders',
};

interface DashboardCustomizeModalProps {
  open: boolean;
  onClose: () => void;
  layout: DashboardLayoutPreferences;
  onSave: (next: DashboardLayoutPreferences) => Promise<void>;
}

export function DashboardCustomizeModal({
  open,
  onClose,
  layout,
  onSave,
}: DashboardCustomizeModalProps) {
  const [preset, setPreset] = useState(layout.layoutPreset);
  const [widgets, setWidgets] = useState<DashboardWidgetConfig[]>(layout.widgets);
  const [saving, setSaving] = useState(false);

  const toggleVisible = (id: DashboardWidgetConfig['id']) => {
    setWidgets((prev) =>
      prev.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w))
    );
  };

  const moveWidget = (index: number, delta: -1 | 1) => {
    setWidgets((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy.map((w, idx) => ({ ...w, order: idx + 1 }));
    });
  };

  const changeChartType = (
    id: DashboardWidgetConfig['id'],
    chartType: DashboardWidgetConfig['chartType']
  ) => {
    setWidgets((prev) => prev.map((w) => (w.id === id ? { ...w, chartType } : w)));
  };

  const handleReset = () => {
    setPreset('standard');
    setWidgets(DEFAULT_DASHBOARD_WIDGETS);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ layoutPreset: preset, widgets });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Customize Dashboard"
      description="Show, hide, reorder widgets, or choose chart types. Persisted in your database profile."
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="dash-preset" className="text-xs font-medium text-muted-foreground">
            Layout Preset
          </label>
          <select
            id="dash-preset"
            value={preset}
            onChange={(e) => setPreset(e.target.value as DashboardLayoutPreferences['layoutPreset'])}
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          >
            <option value="standard">Standard Balanced</option>
            <option value="compact">Compact Overview</option>
            <option value="cashflow_focus">Cash-Flow Priority</option>
          </select>
        </div>

        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {widgets.map((widget, idx) => (
            <div
              key={widget.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => toggleVisible(widget.id)}
                  aria-label={`Toggle ${WIDGET_LABELS[widget.id]}`}
                  className={`rounded-md p-1.5 transition ${
                    widget.visible
                      ? 'bg-primary/15 text-primary'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {widget.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                </button>
                <span className={`truncate text-xs font-medium ${!widget.visible ? 'text-muted-foreground line-through' : ''}`}>
                  {WIDGET_LABELS[widget.id] ?? widget.id}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {widget.id === 'income_vs_expense' && (
                  <select
                    aria-label="Chart type for Income vs Expenses"
                    value={widget.chartType}
                    onChange={(e) =>
                      changeChartType(widget.id, e.target.value as DashboardWidgetConfig['chartType'])
                    }
                    className="rounded border border-input bg-background px-2 py-1 text-[11px]"
                  >
                    <option value="bar">Bar</option>
                    <option value="area">Area</option>
                    <option value="line">Line</option>
                  </select>
                )}

                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveWidget(idx, -1)}
                  aria-label={`Move ${WIDGET_LABELS[widget.id]} up`}
                  className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === widgets.length - 1}
                  onClick={() => moveWidget(idx, 1)}
                  aria-label={`Move ${WIDGET_LABELS[widget.id]} down`}
                  className="rounded p-1 text-muted-foreground hover:bg-muted disabled:opacity-30"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={handleReset}
            className="text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Reset to defaults
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Layout'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
