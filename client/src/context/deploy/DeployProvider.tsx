import { useState, type FC, type PropsWithChildren } from "react";
import { DeployContext } from "./DeployContext";
import type { DeployBodyType, DeploymentResult } from "@/types";
import { streamText } from "@/lib/api";

const DeployProvider: FC<PropsWithChildren> = ({ children }) => {
  const [logs, setLogs] = useState<string[]>([]);
  const [isDeploying, setIsDeploying] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [deploymentResult, setDeploymentResult] =
    useState<DeploymentResult | null>(null);

  const resetDeploy = () => {
    setLogs([]);
    setError(null);
    setDeploymentResult(null);
    setIsDeploying(false);
  };

  const tryParseReport = (text: string): DeploymentResult | null => {
    const jsonMatch = text.match(/\{[^]*?"project"[^]*?"status"[^]*?\}/);
    if (!jsonMatch) return null;
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      if (parsed.status === "success" || parsed.status === "error") {
        return {
          status: parsed.status,
          url: parsed.url || undefined,
          error_step: parsed.error_step || undefined,
          message: parsed.message || undefined,
        };
      }
    } catch {
      // not a JSON report
    }
    return null;
  };

  const handleDeploy = async (deployedProjectData: DeployBodyType) => {
    setIsDeploying(true);
    setError(null);
    setDeploymentResult(null);
    setLogs(["> Initializing deployment connection..."]);

    try {
      let buffer = "";
      const fullText = await streamText(
        "/deployment/deploy",
        {
          method: "POST",
          body: JSON.stringify(deployedProjectData),
        },
        (chunk) => {
          buffer += chunk;
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          if (lines.length > 0) {
            setLogs((prev) => [...prev, ...lines]);
          }
        },
      );

      if (buffer.trim()) {
        setLogs((prev) => [...prev, buffer]);
      }

      // The API writes this final block only after saving the project and its deployment.
      const confirmation = /(?:^|\n)DEPLOY_STATUS:SUCCESS\r?\nPROJECT_ID:([a-f0-9]{24})\r?\nVERSION:([^\r\n]+)\r?\nPRODUCTION_URL:([^\r\n]+)\s*$/i.exec(fullText);
      const errMatch = fullText.match(/^ERR:\s*(.+)$/m)?.[1]?.trim();
      const deployFailed = /^DEPLOY_STATUS:FAILED\s*$/m.test(fullText);

      if (confirmation && !deployFailed) {
        const [, projectId, version, productionUrl] = confirmation;
        setLogs((prev) => [...prev, `> Deployed ${version}`]);
        setDeploymentResult({
          status: "success",
          projectId,
          url: productionUrl.trim(),
        });
      } else {
        const report = tryParseReport(fullText);
        const errorReport = report?.status === "error" ? report : undefined;
        setDeploymentResult({
          status: "error",
          error_step: errorReport?.error_step,
          message:
            errMatch ||
            errorReport?.message ||
            (deployFailed
              ? "Deployment failed. Check the logs above for details."
              : "Deployment ended without success confirmation. Check the logs above."),
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Deployment failed";
      setError(message);
      setLogs((prev) => [...prev, `> Error: ${message}`]);
      setDeploymentResult({ status: "error", message });
    } finally {
      setIsDeploying(false);
      setLogs((prev) => [...prev, "> Connection closed."]);
    }
  };

  return (
    <DeployContext.Provider
      value={{
        logs,
        handleDeploy,
        isDeploying,
        error,
        deploymentResult,
        resetDeploy,
      }}
    >
      {children}
    </DeployContext.Provider>
  );
};

export default DeployProvider;
