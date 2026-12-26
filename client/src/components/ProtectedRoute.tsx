import { Suspense } from "react";
import { matchPath, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/context/auth/AuthContext";
import ProjectsProvider from "@/context/projects/ProjectsProvider";

import Header from "./Header";
import {
  DeploymentDetailsSkeleton,
  MachinesSkeleton,
  ProjectsSkeleton,
  RepositoriesSkeleton,
} from "./PageSkeletons";
import { PageLoadingIndicator } from "./ui/skeleton";

const pageSkeletons = [
  ["/user", RepositoriesSkeleton],
  ["/projects", ProjectsSkeleton],
  ["/machines", MachinesSkeleton],
  ["/deployments/:projectId", DeploymentDetailsSkeleton],
] as const;

const ProtectedRoute = ({ adminOnly = false }: { adminOnly?: boolean }) => {
  const { isAuthenticated, isAdmin, initializing } = useAuth();
  const { pathname } = useLocation();
  const PageSkeleton = pageSkeletons.find(([path]) => matchPath(path, pathname))?.[1]
    ?? PageLoadingIndicator;

  if (initializing && adminOnly) return <PageLoadingIndicator />;

  if (!initializing) {
    if (!isAuthenticated) return <Navigate to="/login" replace />;
    if (adminOnly) return isAdmin ? <Outlet /> : <Navigate to="/user" replace />;
    if (isAdmin) {
      const deployment = matchPath("/deployments/:projectId", pathname);
      const section = matchPath("/machines", pathname) ? "machines"
        : matchPath("/projects", pathname) ? "projects"
        : deployment ? `projects/${deployment.params.projectId}` : "insights";
      return <Navigate to={`/dashboard/${section}`} replace />;
    }
  }

  return (
    <div className="min-h-screen scroll-smooth overflow-x-clip mx-auto">
      <Header />
      <div className="w-full px-6">
        <div className="mx-auto max-w-7xl min-h-screen">
          <Suspense fallback={<PageSkeleton />}>
            {initializing ? <PageSkeleton /> : <ProjectsProvider><Outlet /></ProjectsProvider>}
          </Suspense>
        </div>
      </div>
    </div>
  );
};

export default ProtectedRoute;
