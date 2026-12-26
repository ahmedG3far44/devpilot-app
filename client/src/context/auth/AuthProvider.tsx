import { AuthContext } from "./AuthContext";
import { useEffect, useState, type FC, type PropsWithChildren } from "react";
import type { IUser, RepositoryCardData } from "@/types";

const BASE_URL = import.meta.env.VITE_BASE_URL as string;
const SESSION_KEY = "prodpilot-session-account";

function notifySessionChange(user: IUser | null) {
  try {
    localStorage.removeItem("user");
    localStorage.setItem(SESSION_KEY, user ? `${user._id}:${user.isAdmin}` : "signed-out");
  } catch {
    // Session cookies remain authoritative when browser storage is disabled.
  }
}

const AuthProvider: FC<PropsWithChildren> = ({ children }) => {
  const [user, setUser] = useState<IUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState<boolean>(true);
  const [repos, setRepos] = useState<RepositoryCardData[]>([]);
  const [sessionRevision, setSessionRevision] = useState(0);

  const isAdmin = user?.isAdmin || false;
  const isAuthenticated = user?.username ? true : false;

  const login = async (username: string, password: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`${BASE_URL}/auth/password`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || "Invalid username or password");
      }

      const loggedInUser = data.user as IUser;
      setRepos([]);
      setUser(loggedInUser);
      notifySessionChange(loggedInUser);
      return loggedInUser;
    } catch (error) {
      setError((error as Error).message);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await fetch(`${BASE_URL}/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error("Failed to logout");
      }
      await response.json();
      setUser(null);
      setRepos([]);
      notifySessionChange(null);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleSessionChange = (event: StorageEvent) => {
      if (event.key !== SESSION_KEY) return;
      setInitializing(true);
      setUser(null);
      setRepos([]);
      setError(null);
      setSessionRevision((revision) => revision + 1);
    };
    window.addEventListener("storage", handleSessionChange);
    return () => window.removeEventListener("storage", handleSessionChange);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const options = { credentials: "include" as const, signal };

    (async () => {
      try {
        const response = await fetch(`${BASE_URL}/auth/me`, options);
        if (!response.ok) {
          if (!signal.aborted && [401, 403].includes(response.status)) notifySessionChange(null);
          return;
        }
        const { user: sessionUser } = await response.json() as { user?: IUser };
        if (signal.aborted || !sessionUser) return;
        setUser(sessionUser);
        notifySessionChange(sessionUser);
        if (!sessionUser.isAdmin && sessionUser.authProvider !== "local") {
          const reposResponse = await fetch(`${BASE_URL}/user/repos`, options);
          if (!reposResponse.ok) throw new Error("Could not load repositories");
          const result = await reposResponse.json();
          if (!signal.aborted) setRepos(result.data ?? []);
        }
      } catch (error) {
        if (!signal.aborted) setError((error as Error).message);
      } finally {
        if (!signal.aborted) setInitializing(false);
      }
    })();

    return () => controller.abort();
  }, [sessionRevision]);

  return (
    <AuthContext.Provider
      value={{
        user,
        repos: isAdmin ? [] : repos,
        loading,
        initializing,
        error,
        isAdmin,
        isAuthenticated,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export default AuthProvider;
