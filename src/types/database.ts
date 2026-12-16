export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type AccountType = 'bank' | 'cash' | 'wallet' | 'upi_linked';
export type CategoryKind = 'income' | 'expense' | 'repayment' | 'transfer';
export type TransactionType = 'income' | 'expense' | 'repayment' | 'transfer_out' | 'transfer_in' | 'adjustment';
export type TransactionDirection = 'credit' | 'debit';
export type TransactionStatus = 'posted' | 'voided';
export type PaymentMethod = 'upi' | 'bank_transfer' | 'cash' | 'debit_card' | 'auto_debit' | 'other';
export type TdsBasis = 'gross_plus_incentives' | 'gross_only' | 'net_after_deductions';
export type SalaryPeriodStatus = 'draft' | 'expected' | 'partially_received' | 'received' | 'reconciled';
export type DebtStatus = 'active' | 'settled' | 'written_off';
export type LiabilityCategory = 'emi' | 'personal_loan' | 'credit_due' | 'bill' | 'other';
export type LegacyCategory = 'historical_debt' | 'pending_bill' | 'personal_obligation' | 'other';
export type LegacyAdjustmentType = 'increase' | 'decrease' | 'write_off' | 'reclassification';
export type CommitmentType = 'emi' | 'legacy_repayment' | 'liability_repayment' | 'upcoming_bill' | 'custom';
export type CommitmentStatus = 'active' | 'fulfilled' | 'cancelled';

export interface ProfileRow {
  id: string;
  display_name: string;
  currency_code: 'INR';
  locale: string;
  timezone: string;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserPreferencesRow {
  user_id: string;
  theme: 'dark' | 'light' | 'system';
  accent_color: 'emerald' | 'teal' | 'blue' | 'amber' | 'violet';
  density: 'comfortable' | 'compact';
  week_start_day: 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
  default_date_range: 'today' | 'this_week' | 'this_month' | 'last_30_days' | 'this_year';
  currency_format: 'indian_grouped' | 'standard';
  show_paise: boolean;
  default_tds_bps: number;
  default_tds_basis: TdsBasis;
  reminder_settings: Json;
  created_at: string;
  updated_at: string;
}

export interface DashboardPreferencesRow {
  user_id: string;
  layout_preset: 'standard' | 'compact' | 'cashflow_focus';
  widgets: Json;
  updated_at: string;
}

export interface AccountRow {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  institution_name: string | null;
  account_number_last4: string | null;
  opening_balance_paise: number;
  opening_balance_date: string;
  is_default: boolean;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface AccountBalanceViewRow {
  account_id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  opening_balance_paise: number;
  opening_balance_date: string;
  is_default: boolean;
  is_archived: boolean;
  posted_credits_paise: number;
  posted_debits_paise: number;
  current_balance_paise: number;
}

export interface CategoryRow {
  id: string;
  user_id: string;
  name: string;
  kind: CategoryKind;
  color_hex: string;
  icon: string;
  is_system: boolean;
  is_archived: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface TransactionRow {
  id: string;
  user_id: string;
  account_id: string;
  category_id: string | null;
  txn_type: TransactionType;
  direction: TransactionDirection;
  amount_paise: number;
  txn_date: string;
  description: string;
  notes: string | null;
  payment_method: PaymentMethod;
  reference_number: string | null;
  status: TransactionStatus;
  void_reason: string | null;
  voided_at: string | null;
  reverses_txn_id: string | null;
  transfer_group_id: string | null;
  source_type: string;
  source_id: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface LegacyCarryRow {
  id: string;
  user_id: string;
  title: string;
  creditor_name: string | null;
  category: LegacyCategory;
  initial_amount_paise: number;
  outstanding_paise: number;
  is_provisional: boolean;
  is_included_in_planning: boolean;
  incurred_before_date: string;
  status: DebtStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface LiabilityRow {
  id: string;
  user_id: string;
  title: string;
  category: LiabilityCategory;
  lender_name: string | null;
  principal_paise: number;
  outstanding_paise: number;
  emi_amount_paise: number | null;
  due_date: string | null;
  priority: number;
  is_active_for_planning: boolean;
  status: DebtStatus | 'paused';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommitmentRow {
  id: string;
  user_id: string;
  title: string;
  commitment_type: CommitmentType;
  linked_liability_id: string | null;
  linked_legacy_carry_id: string | null;
  planned_amount_paise: number;
  fulfilled_amount_paise: number;
  due_date: string | null;
  is_active: boolean;
  status: CommitmentStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SalaryPeriodRow {
  id: string;
  user_id: string;
  platform_name: string;
  period_start: string;
  period_end: string;
  expected_payout_date: string;
  tds_rate_bps: number;
  tds_basis: TdsBasis;
  fixed_deduction_paise: number;
  status: SalaryPeriodStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DailyEarningRow {
  id: string;
  user_id: string;
  salary_period_id: string;
  earning_date: string;
  order_count: number;
  order_earnings_paise: number;
  incentives_paise: number;
  other_earnings_paise: number;
  deductions_paise: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayoutRecordRow {
  id: string;
  user_id: string;
  salary_period_id: string;
  account_id: string;
  transaction_id: string;
  received_date: string;
  gross_received_paise: number;
  tds_withheld_paise: number;
  other_deductions_paise: number;
  net_received_paise: number;
  reference_number: string | null;
  status: 'posted' | 'voided';
  idempotency_key: string | null;
  notes: string | null;
  created_at: string;
}

export interface AuditLogRow {
  id: string;
  user_id: string;
  entity_table: string;
  entity_id: string;
  action: 'create' | 'update' | 'void' | 'reverse' | 'reconcile' | 'write_off' | 'adjust' | 'delete';
  before_state: Json | null;
  after_state: Json | null;
  reason: string | null;
  request_id: string | null;
  created_at: string;
}

export interface SavingsGoalRow {
  id: string;
  user_id: string;
  name: string;
  goal_type: 'emergency_fund' | 'bike_maintenance' | 'debt_buffer' | 'general';
  target_amount_paise: number;
  current_amount_paise: number;
  target_date: string | null;
  linked_account_id: string | null;
  reserve_from_safe_to_spend: boolean;
  priority: number;
  status: 'active' | 'completed' | 'paused';
  created_at: string;
  updated_at: string;
}

export interface BudgetRow {
  id: string;
  user_id: string;
  name: string;
  period_type: 'weekly' | 'monthly' | 'custom_envelope';
  start_date: string;
  end_date: string;
  total_limit_paise: number;
  alert_threshold_pct: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ReminderRow {
  id: string;
  user_id: string;
  title: string;
  reminder_type: 'emi_due' | 'repayment_due' | 'payout_expected' | 'budget_review' | 'recurring_expense' | 'daily_log' | 'custom';
  due_at: string;
  amount_paise: number | null;
  linked_entity_type: string | null;
  linked_entity_id: string | null;
  status: 'pending' | 'completed' | 'cancelled' | 'snoozed';
  completed_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface DashboardWidgetConfig {
  id:
    | 'actual_balance'
    | 'safe_to_spend'
    | 'active_commitments'
    | 'legacy_outstanding'
    | 'income_vs_expense'
    | 'daily_spending'
    | 'weekly_earnings'
    | 'category_spending'
    | 'debt_progress'
    | 'upcoming_payments'
    | 'savings_progress'
    | 'payout_comparison';
  visible: boolean;
  order: number;
  chartType: 'stat' | 'bar' | 'area' | 'line' | 'donut' | 'list' | 'progress';
}

export interface LegacyAdjustmentRow {
  id: string;
  user_id: string;
  legacy_carry_id: string;
  adjustment_type: LegacyAdjustmentType;
  delta_paise: number;
  previous_outstanding_paise: number;
  new_outstanding_paise: number;
  reason: string;
  confirmed_by_user: boolean;
  created_at: string;
}

export interface LiabilityPaymentRow {
  id: string;
  user_id: string;
  target_type: 'liability' | 'legacy_carry';
  liability_id: string | null;
  legacy_carry_id: string | null;
  transaction_id: string;
  account_id: string;
  amount_paise: number;
  payment_date: string;
  status: 'posted' | 'voided';
  idempotency_key: string | null;
  notes: string | null;
  created_at: string;
}

export interface AccountReconciliationRow {
  id: string;
  user_id: string;
  account_id: string;
  reconciled_date: string;
  ledger_balance_paise: number;
  statement_balance_paise: number;
  discrepancy_paise: number;
  adjustment_txn_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface BudgetCategoryRow {
  id: string;
  user_id: string;
  budget_id: string;
  category_id: string;
  allocated_paise: number;
  created_at: string;
  updated_at: string;
}

export interface SavingsContributionRow {
  id: string;
  user_id: string;
  savings_goal_id: string;
  transaction_id: string | null;
  contribution_type: 'deposit' | 'withdrawal' | 'allocation';
  amount_paise: number;
  contribution_date: string;
  notes: string | null;
  created_at: string;
}

export interface AttachmentRow {
  id: string;
  user_id: string;
  transaction_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  created_at: string;
}

export interface RecurringRuleRow {
  id: string;
  user_id: string;
  title: string;
  txn_type: 'income' | 'expense' | 'repayment';
  category_id: string | null;
  account_id: string;
  amount_paise: number;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval_count: number;
  next_run_date: string;
  end_date: string | null;
  auto_create_reminder: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}


