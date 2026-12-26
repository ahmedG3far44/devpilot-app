import type { RepoCardProps } from "@/types";
import { Link, useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useProject } from "@/context/projects/ProjectsContext";
import { githubRepositoryPath } from "@/lib/github";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import {
  GitFork,
  Star,
  Scale,
  HardDrive,
  ExternalLink,
  GitBranch,
  Lock,
  HardDriveUpload,
  ClipboardCheck,
  Copy,
  Clock,
  ChevronDown,
  History,
} from "lucide-react";
import { useState } from "react";

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  Python: "#3572a5",
  Java: "#b07219",
  Go: "#00add8",
  Rust: "#dea584",
  C: "#555555",
  "C++": "#f34b7d",
  "C#": "#178600",
  Ruby: "#701516",
  PHP: "#4f5d95",
  HTML: "#e34c26",
  CSS: "#563d7c",
  SCSS: "#c6538c",
  Shell: "#89e051",
  Vue: "#41b883",
  Swift: "#f05138",
  Kotlin: "#a97bff",
  Dart: "#00b4ab",
};

function formatSize(sizeInKB: number): string {
  if (sizeInKB < 1024) return `${sizeInKB} KB`;
  if (sizeInKB < 1024 * 1024) return `${(sizeInKB / 1024).toFixed(1)} MB`;
  return `${(sizeInKB / (1024 * 1024)).toFixed(1)} GB`;
}

function timeAgo(value?: Date): string | null {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return null;
  const minutes = Math.floor(Math.max(0, Date.now() - timestamp) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

export function RepoCard({
  repo,
  onDeploy,
  showDeployButton = true,
}: RepoCardProps) {
  const navigate = useNavigate();
  const { projects, loading: projectsLoading } = useProject();
  const [copied, setCopied] = useState<boolean>(false);
  const repository = githubRepositoryPath(repo.clone_url)?.toLowerCase();
  const deployments = repository ? projects.filter((project) =>
    project._id && project.is_deployed !== false &&
    githubRepositoryPath(project.clone_url)?.toLowerCase() === repository,
  ) : [];

  const handleCopyRepoUrl = async () => {
    try {
      await navigator.clipboard.writeText(repo.clone_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be denied by the browser; leave the URL visible.
    }
  };

  const handleDeploy = () => {
    if (onDeploy) {
      onDeploy(repo);
      return;
    }
    navigate(`/deploy/${repo.name.toLowerCase().trim()}`);
  };

  const languageColor =
    (repo.language && LANGUAGE_COLORS[repo.language]) || undefined;
  const updatedAgo = timeAgo(repo.updated_at);

  return (
    <Card className="group flex h-full flex-col gap-0 overflow-hidden py-0 border-border/70 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
      <CardHeader className="pb-3 pt-5 px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <CardTitle className="truncate text-base font-semibold tracking-tight">
                {repo.name}
              </CardTitle>
              {repo.private && (
                <Badge
                  variant="secondary"
                  className="h-5 shrink-0 gap-1 px-1.5 text-[10px] font-medium"
                >
                  <Lock className="h-2.5 w-2.5" />
                  Private
                </Badge>
              )}
            </div>
            {repo.full_name && (
              <CardDescription className="flex min-w-0 items-center gap-1.5 text-xs">
                {repo.owner?.avatar_url && (
                  <img
                    src={repo.owner.avatar_url}
                    alt=""
                    loading="lazy"
                    className="h-4 w-4 shrink-0 rounded-full object-cover"
                  />
                )}
                <span className="truncate">{repo.full_name}</span>
              </CardDescription>
            )}
          </div>
          {repo.html_url && (
            <Button variant="ghost" size="icon-sm" asChild>
              <Link
                to={repo.html_url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${repo.name} on GitHub`}
                title="Open on GitHub"
              >
                <ExternalLink />
              </Link>
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-4 px-5 pb-5">
        <p className="line-clamp-2 min-h-10 text-sm leading-5 text-muted-foreground">
          {repo.description || "No description provided"}
        </p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          {repo.language && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full bg-muted-foreground/60"
                style={languageColor ? { backgroundColor: languageColor } : {}}
              />
              {repo.language}
            </span>
          )}

          {!!repo.stargazers_count && (
            <span className="inline-flex items-center gap-1">
              <Star className="h-3.5 w-3.5" />
              {repo.stargazers_count}
            </span>
          )}

          {!!repo.forks_count && (
            <span className="inline-flex items-center gap-1">
              <GitFork className="h-3.5 w-3.5" />
              {repo.forks_count}
            </span>
          )}

          <span className="inline-flex items-center gap-1">
            <HardDrive className="h-3.5 w-3.5" />
            {formatSize(repo.size)}
          </span>

          {repo.license && (
            <span className="inline-flex items-center gap-1">
              <Scale className="h-3.5 w-3.5" />
              {repo.license.name}
            </span>
          )}

          {updatedAgo && (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              Updated {updatedAgo}
            </span>
          )}
        </div>

        <div className="mt-auto space-y-3">
          <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-muted/40 py-1 pl-2.5 pr-1">
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <code className="flex-1 truncate font-mono text-[11px] text-muted-foreground">
              {repo.clone_url}
            </code>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={handleCopyRepoUrl}
              aria-label={copied ? "Clone URL copied" : "Copy clone URL"}
              title={copied ? "Copied" : "Copy clone URL"}
            >
              {copied ? (
                <ClipboardCheck className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </Button>
          </div>

          {showDeployButton && (
            deployments.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="w-full">
                    <History />
                    View Deployments
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center" className="min-w-48">
                  {deployments.map((project) => (
                    <DropdownMenuItem key={project._id} asChild>
                      <Link to={`/deployments/${project._id}`}>{project.name}</Link>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : deployments.length === 1 ? (
              <Button variant="outline" className="w-full" asChild>
                <Link to={`/deployments/${deployments[0]._id}`}>
                  <History />
                  View Deployments
                </Link>
              </Button>
            ) : projectsLoading ? (
              <Skeleton className="h-9 w-full" />
            ) : (
              <Button onClick={handleDeploy} className="w-full">
                <HardDriveUpload />
                Deploy repository
              </Button>
            )
          )}
        </div>
      </CardContent>
    </Card>
  );
}
