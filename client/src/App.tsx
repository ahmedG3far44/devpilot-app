import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";

import ProtectedRoute from "./components/ProtectedRoute";
import { PageLoadingIndicator } from "./components/ui/skeleton";

const HomePage = lazy(() => import("./pages/home"));
const UserPage = lazy(() => import("./pages/user"));
const Success = lazy(() => import("./pages/success"));
const NotFoundPage = lazy(() => import("./pages/error"));
const Dashboard = lazy(() => import("./pages/dashboard"));
const AdminInsights = lazy(() => import("./pages/admin/insights"));
const AdminUsers = lazy(() => import("./pages/admin/users"));
const AdminUserDetail = lazy(() => import("./pages/admin/user-detail"));
const AdminProjects = lazy(() => import("./pages/admin/projects"));
const AdminProjectDetail = lazy(() => import("./pages/admin/project-detail"));
const AdminMachines = lazy(() => import("./pages/admin/machines"));
const AdminDomains = lazy(() => import("./pages/admin/domains"));
const AdminPlans = lazy(() => import("./pages/admin/plans"));
const AdminSettings = lazy(() => import("./pages/admin/settings"));
const ProjectsPage = lazy(() => import("./pages/projects"));
const MachinesPage = lazy(() => import("./pages/machines"));
const DeploymentDetails = lazy(() => import("./pages/deployments-details"));
const DeploymentProjectForm = lazy(
  () => import("./components/DeploymentProjectForm"),
);
const Login = lazy(() => import("./pages/login"));

function LegacyAdminUserRoute() {
  const { userId } = useParams();
  return <Navigate to={userId ? `/dashboard/manageusers/${userId}` : "/dashboard/manageusers"} replace />;
}

const App = () => {
  return (
    <BrowserRouter>
      <Analytics />
      <Suspense fallback={<PageLoadingIndicator />}>
        <Routes>
          {/* Public Routes */}
          <Route index path="/" element={<HomePage />} />
          <Route index path="/login" element={<Login />} />

          {/* Not Found Route */}
          <Route path="*" element={<NotFoundPage />} />

          {/* User Protected Routes */}
          <Route path="/" element={<ProtectedRoute />}>
            <Route path="user" element={<UserPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="machines" element={<MachinesPage />} />
            <Route
              path="deploy/:repoName"
              element={<DeploymentProjectForm />}
            />
            <Route
              path="deployments/:projectId"
              element={<DeploymentDetails />}
            />
            <Route path="success" element={<Success />} />
          </Route>

          {/* Admin Protected Routes */}
          <Route path="/dashboard" element={<ProtectedRoute adminOnly />}>
            <Route element={<Dashboard />}>
              <Route index element={<Navigate to="insights" replace />} />
              <Route path="insights" element={<AdminInsights />} />
              <Route path="manageusers" element={<AdminUsers />} />
              <Route path="manageusers/:userId" element={<AdminUserDetail />} />
              <Route path="users/:userId?" element={<LegacyAdminUserRoute />} />
              <Route path="projects" element={<AdminProjects />} />
              <Route
                path="projects/:projectId"
                element={<AdminProjectDetail />}
              />
              <Route path="machines" element={<AdminMachines />} />
              <Route path="domains" element={<AdminDomains />} />
              <Route path="plans" element={<AdminPlans />} />
              <Route path="settings" element={<AdminSettings />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
};

export default App;
