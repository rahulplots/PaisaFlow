import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, PieChart as PieIcon, TrendingUp, Wallet } from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatInr, paiseToInrNumber } from '@/domain/finance';
import type { CategoryBreakdownItem } from '@/domain/finance';

export interface DailySeriesPoint {
  date: string;
  label: string;
  incomePaise: number;
  expensePaise: number;
  incomeInr: number;
  expenseInr: number;
}

export interface EarningsSeriesPoint {
  date: string;
  label: string;
  orderEarningsInr: number;
  incentivesInr: number;
  totalInr: number;
}

export interface PayoutComparisonPoint {
  periodLabel: string;
  expectedInr: number;
  actualInr: number;
}

const CHART_PALETTE = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#f97316'];

function InrTooltipFormatter(value: number | string, showPaise: boolean) {
  const num = typeof value === 'number' ? value : Number(value);
  return formatInr(Math.round(num * 100), { showPaise });
}

export function IncomeVsExpenseChart({
  data,
  chartType,
  showPaise,
  onSelectDate,
}: {
  data: DailySeriesPoint[];
  chartType: 'bar' | 'area' | 'line';
  showPaise: boolean;
  onSelectDate: (date: string) => void;
}) {
  if (data.length === 0) {
    return (
      <EmptyState
        icon={<BarChart3 className="h-5 w-5" />}
        title="No posted income or expenses in this range"
        description="Add a transaction with Quick Add or widen your date range to visualize cash flow."
      />
    );
  }

  const handleChartClick = (state: { activePayload?: Array<{ payload?: DailySeriesPoint }> } | null) => {
    const clickedDate = state?.activePayload?.[0]?.payload?.date;
    if (clickedDate) onSelectDate(clickedDate);
  };

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        {chartType === 'line' ? (
          <LineChart data={data} onClick={handleChartClick}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
            <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
            <Tooltip
              formatter={(value: number) => InrTooltipFormatter(value, showPaise)}
              contentStyle={{
                backgroundColor: 'hsl(var(--card))',
                borderColor: 'hsl(var(--border))',
                borderRadius: '0.5rem',
                fontSize: '12px',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '12px' }} />
            <Line type="monotone" dataKey="incomeInr" name="Income (₹)" stroke="#10b981" strokeWidth={2} />
            <Line type="monotone" dataKey="expenseInr" name="Expenses (₹)" stroke="#ef4444" strokeWidth={2} />
          </LineChart>
        ) : chartType === 'area' ? (
          <AreaChart data={data} onClick={handleChartClick}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
            <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
            <Tooltip
              formatter={(value: number) => InrTooltipFormatter(value, showPaise)}
              contentStyle={{
                backgroundColor: 'hsl(var(--card))',
                borderColor: 'hsl(var(--border))',
                borderRadius: '0.5rem',
                fontSize: '12px',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '12px' }} />
            <Area type="monotone" dataKey="incomeInr" name="Income (₹)" stroke="#10b981" fill="#10b98133" />
            <Area type="monotone" dataKey="expenseInr" name="Expenses (₹)" stroke="#ef4444" fill="#ef444433" />
          </AreaChart>
        ) : (
          <BarChart data={data} onClick={handleChartClick}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
            <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
            <Tooltip
              formatter={(value: number) => InrTooltipFormatter(value, showPaise)}
              contentStyle={{
                backgroundColor: 'hsl(var(--card))',
                borderColor: 'hsl(var(--border))',
                borderRadius: '0.5rem',
                fontSize: '12px',
              }}
            />
            <Legend wrapperStyle={{ fontSize: '12px' }} />
            <Bar dataKey="incomeInr" name="Income (₹)" fill="#10b981" radius={[4, 4, 0, 0]} cursor="pointer" />
            <Bar dataKey="expenseInr" name="Expenses (₹)" fill="#ef4444" radius={[4, 4, 0, 0]} cursor="pointer" />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function DailySpendingTrendChart({
  data,
  showPaise,
  onSelectDate,
}: {
  data: DailySeriesPoint[];
  showPaise: boolean;
  onSelectDate: (date: string) => void;
}) {
  if (data.length === 0) {
    return (
      <EmptyState
        icon={<TrendingUp className="h-5 w-5" />}
        title="No spending trend yet"
        description="Posted expenses across the selected timeframe will plot here."
      />
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          onClick={(state) => {
            const d = state?.activePayload?.[0]?.payload?.date as string | undefined;
            if (d) onSelectDate(d);
          }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
          <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
          <Tooltip
            formatter={(value: number) => InrTooltipFormatter(value, showPaise)}
            contentStyle={{
              backgroundColor: 'hsl(var(--card))',
              borderColor: 'hsl(var(--border))',
              borderRadius: '0.5rem',
              fontSize: '12px',
            }}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Area
            type="monotone"
            dataKey="expenseInr"
            name="Daily Spend (₹)"
            stroke="#f59e0b"
            fill="#f59e0b33"
            strokeWidth={2}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function WeeklyEarningsChart({
  data,
  showPaise,
}: {
  data: EarningsSeriesPoint[];
  showPaise: boolean;
}) {
  if (data.length === 0) {
    return (
      <EmptyState
        icon={<Wallet className="h-5 w-5" />}
        title="No daily gig earnings logged"
        description="Log BigBasket order earnings and incentives in Earnings to track weekly accruals."
      />
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
          <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
          <Tooltip
            formatter={(value: number) => InrTooltipFormatter(value, showPaise)}
            contentStyle={{
              backgroundColor: 'hsl(var(--card))',
              borderColor: 'hsl(var(--border))',
              borderRadius: '0.5rem',
              fontSize: '12px',
            }}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Bar dataKey="orderEarningsInr" stackId="earn" name="Orders (₹)" fill="#10b981" />
          <Bar dataKey="incentivesInr" stackId="earn" name="Incentives (₹)" fill="#06b6d4" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CategorySpendingChart({
  items,
  showPaise,
  onSelectCategory,
}: {
  items: CategoryBreakdownItem[];
  showPaise: boolean;
  onSelectCategory: (categoryId: string | null, categoryName: string) => void;
}) {
  const expenseItems = items.filter((i) => i.kind === 'expense');

  if (expenseItems.length === 0) {
    return (
      <EmptyState
        icon={<PieIcon className="h-5 w-5" />}
        title="No categorized expenses yet"
        description="Once expenses are posted, click any slice or category pill to inspect matching transactions."
      />
    );
  }

  const chartData = expenseItems.map((item) => ({
    ...item,
    valueInr: paiseToInrNumber(item.totalPaise),
  }));

  return (
    <div className="grid gap-4 md:grid-cols-2 items-center">
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              dataKey="valueInr"
              nameKey="categoryName"
              innerRadius={52}
              outerRadius={84}
              paddingAngle={2}
              onClick={(entry: CategoryBreakdownItem) =>
                onSelectCategory(entry.categoryId, entry.categoryName)
              }
              cursor="pointer"
            >
              {chartData.map((entry, idx) => (
                <Cell key={`${entry.categoryName}-${idx}`} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip
              formatter={(value: number) => InrTooltipFormatter(value, showPaise)}
              contentStyle={{
                backgroundColor: 'hsl(var(--card))',
                borderColor: 'hsl(var(--border))',
                borderRadius: '0.5rem',
                fontSize: '12px',
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>

      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
        {expenseItems.map((item, idx) => (
          <button
            key={`${item.categoryId ?? 'none'}-${idx}`}
            type="button"
            onClick={() => onSelectCategory(item.categoryId, item.categoryName)}
            className="flex w-full items-center justify-between rounded-lg border border-border bg-muted/20 px-3 py-2 text-left text-xs transition hover:border-primary/50 hover:bg-muted/50"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
              />
              <span className="truncate font-medium">{item.categoryName}</span>
            </div>
            <span className="font-semibold tabular-nums">
              {formatInr(item.totalPaise, { showPaise })}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function ExpectedVsActualPayoutChart({
  data,
  showPaise,
}: {
  data: PayoutComparisonPoint[];
  showPaise: boolean;
}) {
  if (data.length === 0) {
    return (
      <EmptyState
        icon={<BarChart3 className="h-5 w-5" />}
        title="No salary periods created yet"
        description="Create a weekly salary period in Payouts to compare estimated net payout against bank receipts."
      />
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey="periodLabel" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
          <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
          <Tooltip
            formatter={(value: number) => InrTooltipFormatter(value, showPaise)}
            contentStyle={{
              backgroundColor: 'hsl(var(--card))',
              borderColor: 'hsl(var(--border))',
              borderRadius: '0.5rem',
              fontSize: '12px',
            }}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Bar dataKey="expectedInr" name="Expected Net (Est.)" fill="#64748b" radius={[4, 4, 0, 0]} />
          <Bar dataKey="actualInr" name="Actual Received (₹)" fill="#10b981" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
