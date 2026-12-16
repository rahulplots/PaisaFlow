import { Link } from 'react-router-dom';
import { Database, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

interface ModuleShellProps {
  title: string;
  phase: string;
  description: string;
}

export function ModuleShell({ title, phase, description }: ModuleShellProps) {
  const { profile } = useAuth();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="rounded-xl border border-border bg-card p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <span className="rounded-md border border-border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
            Scheduled for {phase}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-primary">
            <Database className="h-4 w-4" />
            <h2 className="text-sm font-semibold">Database Foundation Ready</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            PostgreSQL schema, RLS policies, and atomic financial RPCs for this module are defined in{' '}
            <code>supabase/migrations/</code>. No fake placeholder data is displayed.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-primary">
            <ShieldCheck className="h-4 w-4" />
            <h2 className="text-sm font-semibold">Account Status</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            {profile?.onboarding_completed
              ? 'Initial baseline configured. Ready for Phase 2 Financial Engine.'
              : 'Initial baseline not configured yet.'}
          </p>
          {!profile?.onboarding_completed && (
            <Link to="/onboarding" className="inline-block text-xs font-medium text-primary hover:underline">
              Complete onboarding setup →
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
