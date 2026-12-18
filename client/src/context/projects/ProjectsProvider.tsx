import { useEffect, useState, type FC, type PropsWithChildren } from "react";
import { ProjectsContext } from "./ProjectsContext";
import type { ProjectData, ProjectDetailsResponse } from "@/types";
import { api } from "@/lib/api";

const ProjectsProvider: FC<PropsWithChildren> = ({ children }) => {
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjectsList] = useState<ProjectData[]>([]);
  const [logs] = useState<string[]>([]);

  const [loading, setLoading] = useState<boolean>(false);
  const [redeploying, setRedeploying] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const getProjectsList = async () => {
    try {
      setLoading(true);
      setError(null);
      const results = await api<{ data: ProjectData[] }>("/project");
      setProjectsList(results.data);
      return results.data;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const getProjectDetailsById = async (projectId: string) => {
    try {
      const results = await api<{ data: ProjectDetailsResponse }>(
        `/deployment/${projectId}`,
      );
      return results.data;
    } catch (err) {
      setError((err as Error).message);
      return undefined;
    }
  };

  useEffect(() => {
    getProjectsList();
  }, []);

  const startServer = async (projectId: string) => {
    try {
      setStarting(true);
      setError(null);
      await api(`/deployment/${projectId}/start`, { method: "POST" });
      await getProjectsList();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const stopServer = async (projectId: string) => {
    try {
      setStopping(true);
      setError(null);
      await api(`/deployment/${projectId}/stop`, { method: "POST" });
      await getProjectsList();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setStopping(false);
    }
  };

  const deleteProject = async (projectId: string) => {
    try {
      setDeleting(true);
      setError(null);
      await api(`/deployment/${projectId}`, { method: "DELETE" });
      setProjectsList((prev) => prev.filter((p) => p._id !== projectId));
    } catch (err) {
      setError((err as Error).message);
      throw err;
    } finally {
      setDeleting(false);
    }
  };

  const redeploy = async (projectId: string) => {
    try {
      setRedeploying(true);
      setError(null);
      const response = await fetch(
        `${import.meta.env.VITE_BASE_URL}/deployment/${projectId}/redeploy`,
        { method: "POST", credentials: "include" },
      );
      await response.text();
      await getProjectsList();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRedeploying(false);
    }
  };

  return (
    <ProjectsContext.Provider
      value={{
        projects,
        project: null,
        getProjectsList,
        setLogs: () => {},
        getProjectDetailsById,
        logs,
        redeploying,
        starting,
        stopping,
        deleting,
        loading,
        redeploy,
        deleteProject,
        startServer,
        stopServer,
        streamLogs: async () => {},
        error,
      }}
    >
      {children}
    </ProjectsContext.Provider>
  );
};

export default ProjectsProvider;
