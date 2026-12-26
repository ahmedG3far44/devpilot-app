import { Suspense, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  BarChart3,
  FolderGit2,
  Globe2,
  Layers,
  Loader2,
  LogOut,
  Server,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";

import Seo from "@/components/Seo";
import { AdminPageSkeleton } from "@/components/admin/loading";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/auth/AuthContext";

const links = [
  { to: "/dashboard/insights", label: "Insights", icon: BarChart3 },
  { to: "/dashboard/manageusers", label: "Manage users", icon: Users },
  { to: "/dashboard/projects", label: "Projects", icon: FolderGit2 },
  { to: "/dashboard/domains", label: "Domains", icon: Globe2 },
  { to: "/dashboard/machines", label: "Machines", icon: Server },
  { to: "/dashboard/plans", label: "Plans", icon: Layers },
  { to: "/dashboard/settings", label: "Settings", icon: Settings },
];

const sideLinkClass = (active: boolean) =>
  cn(
    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
    "justify-center lg:justify-start",
    active
      ? "bg-accent/70 text-foreground"
      : "text-muted-foreground hover:bg-accent/30 hover:text-foreground",
  );

const Dashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const scrollPanel = useRef<HTMLDivElement>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const section = pathname.split("/")[2];
  const skeleton = section === "insights" ? "insights"
    : section === "machines" || section === "settings" ? "form"
    : pathname.split("/")[3] ? "detail" : "table";

  useEffect(() => {
    scrollPanel.current?.scrollTo(0, 0);
  }, [pathname]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      navigate("/login", { replace: true });
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Seo
        title="Admin dashboard"
        description="ProdPilot platform administration."
        canonicalPath="/dashboard"
        noindex
      />

      <aside className="fixed inset-y-0 left-0 z-40 flex w-16 flex-col border-r border-border bg-card lg:w-64">
        <div className="flex h-16 shrink-0 items-center justify-center gap-2.5 border-b border-border px-3 lg:justify-start lg:px-5">
          <img
            src="/icon.svg"
            alt="ProdPilot"
            className="h-9 w-9 rounded-full object-cover"
          />
          <div className="hidden min-w-0 lg:block">
            <p className="truncate text-sm font-semibold leading-tight">
              ProdPilot
            </p>
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <ShieldCheck className="h-3 w-3" />
              Admin console
            </p>
          </div>
        </div>

        <nav
          aria-label="Admin"
          className="flex-1 space-y-1 overflow-y-auto p-2 lg:p-3"
        >
          {links.map((link) => {
            const Icon = link.icon;
            return (
              <NavLink
                key={link.to}
                to={link.to}
                title={link.label}
                aria-label={link.label}
                className={({ isActive }) => sideLinkClass(isActive)}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="hidden lg:inline">{link.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="shrink-0 space-y-1 border-t border-border p-2 lg:p-3">
          <div className="hidden items-center gap-2.5 rounded-lg px-2 py-2 lg:flex">
            <img
              src={user?.avatar_url || "/icon.svg"}
              alt={user?.username || "Admin"}
              className="h-8 w-8 rounded-full object-cover ring-2 ring-background"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">
                @{user?.username}
              </p>
              <p className="text-xs text-muted-foreground">Administrator</p>
            </div>
          </div>

          <Link
            to="/"
            title="Back to app"
            className={sideLinkClass(false)}
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">Back to app</span>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            title="Sign out"
            className={cn(
              sideLinkClass(false),
              "w-full text-destructive hover:bg-destructive/10 hover:text-destructive disabled:opacity-60",
            )}
          >
            {loggingOut ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            ) : (
              <LogOut className="h-4 w-4 shrink-0" />
            )}
            <span className="hidden lg:inline">Sign out</span>
          </button>
        </div>
      </aside>

      <div ref={scrollPanel} className="ml-16 h-dvh overflow-y-auto lg:ml-64">
        <main className="mx-auto w-full max-w-[1600px] p-4 sm:p-6 lg:p-8">
          <Suspense fallback={<AdminPageSkeleton variant={skeleton} />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
};

export default Dashboard;
