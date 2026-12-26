import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { Paginated } from "@/types";
import { cn } from "@/lib/utils";

export function AdminPagination({
  pagination, loading, onPageChange,
}: {
  pagination: Paginated<unknown>["pagination"];
  loading?: boolean;
  onPageChange: (page: number) => void;
}) {
  if (pagination.pages <= 1) return null;

  return (
    <nav aria-label="Pagination" className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>Page {pagination.page} of {pagination.pages}</span>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" disabled={loading || pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}>
          Previous
        </Button>
        <Button variant="outline" size="sm" disabled={loading || pagination.page >= pagination.pages}
          onClick={() => onPageChange(pagination.page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  );
}

const STATUS_STYLES: Record<string, string> = {
  success: "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/30",
  failed: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30",
  pending: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30",
  active: "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/30",
  stopped: "bg-muted text-muted-foreground border-border",
  ready: "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/30",
  preparing: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30",
  blocked: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium capitalize",
        STATUS_STYLES[status] ?? "bg-muted text-muted-foreground border-border",
      )}
    >
      {status}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        {icon && <span className="text-muted-foreground">{icon}</span>}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions}
    </div>
  );
}
