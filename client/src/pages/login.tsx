import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Github, Loader2, LockKeyhole, UserRound } from "lucide-react";

import LoginButton from "@/components/LoginButton";
import Seo from "@/components/Seo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/context/auth/AuthContext";

const Login = () => {
  const { isAuthenticated, isAdmin, initializing, login } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={isAdmin ? "/dashboard" : "/user"} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!username.trim() || !password) return;

    setSubmitting(true);
    setFormError(null);
    try {
      const user = await login(username.trim(), password);
      navigate(user.isAdmin ? "/dashboard" : "/user", { replace: true });
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Unable to sign in",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Seo
        title="Sign in"
        description="Sign in to ProdPilot with your GitHub account or an admin account to deploy and monitor applications."
        canonicalPath="/login"
        noindex
      />
      <div className="w-full max-w-md">
        <div className="bg-card border rounded-lg shadow-lg p-8">
          <div className="flex flex-col items-center justify-center gap-1 mb-8">
            <img src="/icon.svg" width={80} height={80} alt="ProdPilot Logo" />
            <h1 className="text-2xl font-bold">
              <span>Dev</span>
              <span>Pilot</span>
            </h1>
          </div>

          <div className="text-center mb-6">
            <h2 className="text-2xl font-bold mb-2">Welcome Back</h2>
            <p className="text-muted-foreground text-sm">
              Sign in to continue to your account
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="username">Username</Label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="username"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="admin"
                  className="pl-9"
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  className="pl-9"
                  disabled={submitting}
                />
              </div>
            </div>

            {formError && (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {formError}
              </p>
            )}

            <Button
              type="submit"
              className="w-full"
              disabled={submitting || !username.trim() || !password}
            >
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Sign in
            </Button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <span className="text-xs uppercase tracking-wide text-muted-foreground">
              or
            </span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <LoginButton className="w-full">
            <Github className="w-5 h-5" />
            <span>Continue with GitHub</span>
          </LoginButton>

          {import.meta.env.DEV && (
            <p className="mt-6 rounded-md border border-dashed border-border px-3 py-2 text-center text-xs text-muted-foreground">
              Seeded admin account:{" "}
              <span className="font-mono text-foreground">admin</span> /{" "}
              <span className="font-mono text-foreground">Admin@12345</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default Login;
