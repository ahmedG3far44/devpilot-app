import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, GitBranch, LoaderCircle, Terminal, Webhook, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ActiveDeploymentInfo } from "@/hooks/useProjectEvents";
import { cn } from "@/lib/utils";

export function WebhookDeploymentTerminal({
  deployment,
  logs,
  connected,
}: {
  deployment: ActiveDeploymentInfo;
  logs: string[];
  connected: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const followTail = useRef(true);
  const logId = useId();

  useEffect(() => {
    const element = viewport.current;
    if (element && expanded && followTail.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [logs, expanded]);

  if (dismissed) return null;

  return (
    <div className="container mx-auto pt-6">
      <section aria-label="Webhook auto-deploy" className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 p-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <Webhook className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="text-sm font-semibold">GitHub webhook auto-deploy</h2>
                <Badge variant="outline" role="status" className="gap-1.5 border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                  <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />
                  {connected ? "In progress" : "Reconnecting"}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="font-mono">{deployment.version}</span>
                {deployment.branch && (
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <GitBranch className="size-3 shrink-0" aria-hidden="true" />
                    <span className="break-all font-mono">{deployment.branch}</span>
                  </span>
                )}
                {deployment.commit?.sha && <code>{deployment.commit.sha.slice(0, 7)}</code>}
              </div>
              {deployment.commit?.message && (
                <p className="truncate text-xs text-muted-foreground">{deployment.commit.message}</p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={expanded}
              aria-controls={logId}
              onClick={() => {
                if (!expanded) followTail.current = true;
                setExpanded(!expanded);
              }}
            >
              <Terminal aria-hidden="true" />
              {expanded ? "Hide logs" : "Show logs"}
              <ChevronDown className={cn("transition-transform motion-reduce:transition-none", expanded && "rotate-180")} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close auto-deploy terminal"
              onClick={() => setDismissed(true)}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div id={logId} hidden={!expanded} className="border-t bg-zinc-950 text-zinc-200">
          <div className="border-b border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-400">Live build logs</div>
          <div
            ref={viewport}
            role="region"
            aria-label="Auto-deploy log output"
            tabIndex={0}
            onScroll={(event) => {
              const element = event.currentTarget;
              followTail.current = element.scrollHeight - element.scrollTop - element.clientHeight < 32;
            }}
            className="max-h-[min(45vh,24rem)] min-h-24 overflow-auto overscroll-contain px-4 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-zinc-500"
          >
            {logs.length ? (
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-5">{logs.join("\n")}</pre>
            ) : (
              <p className="text-xs text-zinc-400">Waiting for the first log line…</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
