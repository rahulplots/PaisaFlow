import type { ReactNode } from 'react';
import { CalendarDays, type LucideIcon } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { formatTodayDisplay } from '@/domain/finance';

interface PageHeaderProps {
  icon: LucideIcon;
  title: string;
  subtitle: ReactNode;
  actions?: ReactNode;
  illustration?: ReactNode;
  showTodayBadge?: boolean;
}

/**
 * Unified PaisaFlow hero page header matching the Midnight Navy -> Deep Teal aesthetic.
 * Ensures visual continuity, icon anchoring, and crisp today-date alignment across every module.
 */
export function PageHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
  illustration,
  showTodayBadge = true,
}: PageHeaderProps) {
  const { profile } = useAuth();
  const timeZone = profile?.timezone ?? 'Asia/Kolkata';
  const todayFormatted = formatTodayDisplay(new Date(), timeZone);

  return (
    <section className="relative overflow-hidden rounded-2xl border border-[#2AA198]/35 bg-gradient-to-br from-[#021048] via-[#052954] to-[#085C5E]/90 p-5 text-white shadow-lg shadow-[#021048]/35">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#88F5E3]/30 bg-[#085C5E]/65 text-[#88F5E3] shadow-inner">
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">{title}</h1>
              {showTodayBadge && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#88F5E3]/25 bg-[#021048]/60 px-2.5 py-0.5 text-[11px] font-medium text-[#88F5E3] whitespace-nowrap">
                  <CalendarDays className="h-3 w-3 shrink-0" />
                  {todayFormatted}
                </span>
              )}
            </div>
            <div className="text-xs text-[#88F5E3]/80 leading-relaxed">{subtitle}</div>
          </div>
        </div>

        {(actions || illustration) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0 lg:justify-end">
            {actions}
            {illustration}
          </div>
        )}
      </div>
    </section>
  );
}
