import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-md bg-muted motion-safe:animate-pulse", className)}
    />
  );
}

export function LoadingStatus({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <>
      <span role="status" className="sr-only">{label}</span>
      <div aria-busy="true" aria-hidden="true">{children}</div>
    </>
  );
}

export function PageLoadingIndicator({ label = "Loading page" }: { label?: string }) {
  return (
    <div role="status" className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
      <div aria-hidden="true" className="flex gap-2">
        <Skeleton className="size-2.5 rounded-full bg-primary/60" />
        <Skeleton className="size-2.5 rounded-full bg-primary/60 [animation-delay:150ms]" />
        <Skeleton className="size-2.5 rounded-full bg-primary/60 [animation-delay:300ms]" />
      </div>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  );
}
