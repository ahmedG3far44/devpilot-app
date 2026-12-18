import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "@/context/auth/AuthContext";

import Header from "./Header";

const RouteLoader = () => (
  <div className="flex min-h-screen items-center justify-center">
    <span className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-foreground" />
  </div>
);

const ProtectedRoute = ({ adminOnly = false }: { adminOnly?: boolean }) => {
  const { isAuthenticated, isAdmin, initializing } = useAuth();

  if (initializing) return <RouteLoader />;

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (adminOnly) {
    if (!isAdmin) return <Navigate to="/user" replace />;
    // The admin dashboard renders its own full-height sidebar layout.
    return <Outlet />;
  }

  // Admin accounts may only use the dashboard and the landing page.
  if (isAdmin) return <Navigate to="/" replace />;

  return (
    <div className="min-h-screen scroll-smooth overflow-x-clip mx-auto">
      <Header />
      <div className="w-full px-6">
        <div className="mx-auto max-w-7xl min-h-screen">
          <Outlet />
        </div>
      </div>
    </div>
  );
};

export default ProtectedRoute;
