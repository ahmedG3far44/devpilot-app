import { AuthContext } from "./AuthContext";
import { useEffect, useState, type FC, type PropsWithChildren } from "react";
import type { IUser, RepositoryCardData } from "@/types";

const BASE_URL = import.meta.env.VITE_BASE_URL as string;

const AuthProvider: FC<PropsWithChildren> = ({ children }) => {
  const [user, setUser] = useState<IUser | null>(() => {
    try {
      const stored = localStorage.getItem("user");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [initializing, setInitializing] = useState<boolean>(true);
  const [repos, setRepos] = useState<RepositoryCardData[]>([]);

  const isAdmin = user?.isAdmin || false;
  const isAuthenticated = user?.username ? true : false;

  const getCurrentUserSesssion = async (): Promise<IUser | null> => {
    try {
      const response = await fetch(`${BASE_URL}/auth/me`, {
        credentials: "include",
      });

      if (response.status === 401) {
        localStorage.removeItem("user");
        setUser(null);
        return null;
      }

      if (!response.ok) {
        throw new Error("Failed to get current user session");
      }

      const data = await response.json();

      if (data?.user) {
        localStorage.setItem("user", JSON.stringify(data.user));
        setUser(data.user);
        return data.user as IUser;
      }
      return null;
    } catch (error) {
      setError((error as Error).message);
      return null;
    }
  };

  const getReposList = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await fetch(`${BASE_URL}/user/repos`, {
        credentials: "include",
      });
      if (!response.ok) {
        return;
      }
      const repos = await response.json();
      setRepos(repos.data ?? []);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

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
      localStorage.setItem("user", JSON.stringify(loggedInUser));
      setUser(loggedInUser);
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
      localStorage.removeItem("user");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;

    (async () => {
      const sessionUser = await getCurrentUserSesssion();
      if (active && sessionUser && sessionUser.authProvider !== "local") {
        await getReposList();
      }
      if (active) setInitializing(false);
    })();

    return () => {
      active = false;
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        repos,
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
