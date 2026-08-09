import { useState, useCallback, type FC, type PropsWithChildren } from "react";
import { MachinesContext } from "./MachinesContext";
import type { CreateMachineBody, Machine } from "@/types";

const BASE_URL = import.meta.env.VITE_BASE_URL as string;

const MachinesProvider: FC<PropsWithChildren> = ({ children }) => {
    const [machines, setMachines] = useState<Machine[]>([]);
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    const fetchMachines = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const response = await fetch(`${BASE_URL}/machine`, {
                credentials: "include",
            });
            if (!response.ok) {
                throw new Error(response.statusText);
            }
            const data = await response.json();
            setMachines(data.machines ?? []);
        } catch (err) {
            setError(
                err instanceof Error ? err.message : "Failed to fetch machines",
            );
        } finally {
            setLoading(false);
        }
    }, []);

    const addMachine = useCallback(
        async (data: CreateMachineBody): Promise<Machine> => {
            setError(null);
            const response = await fetch(`${BASE_URL}/machine`, {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(data),
            });

            const payload = await response.json();

            if (!response.ok) {
                const details = payload?.details
                    ? ` (${payload.details})`
                    : "";
                throw new Error(
                    payload?.error || "Failed to add machine" + details,
                );
            }

            setMachines((prev) => [payload.machine, ...prev]);
            return payload.machine as Machine;
        },
        [],
    );

    const testMachine = useCallback(async (id: string): Promise<void> => {
        const response = await fetch(`${BASE_URL}/machine/${id}/test`, {
            method: "POST",
            credentials: "include",
        });
        const payload = await response.json();
        if (!response.ok) {
            const details = payload?.details
                ? ` (${payload.details})`
                : "";
            throw new Error(
                payload?.error || "Connection failed" + details,
            );
        }
    }, []);

    const prepareMachine = useCallback(
        async (
            id: string,
            onLog: (line: string) => void,
        ): Promise<{ success: boolean }> => {
            setError(null);
            try {
                const response = await fetch(
                    `${BASE_URL}/machine/${id}/prepare`,
                    {
                        method: "POST",
                        credentials: "include",
                    },
                );

                if (!response.ok) {
                    const payload = await response.json().catch(() => null);
                    throw new Error(
                        payload?.error ||
                            `Server Error: ${response.statusText}`,
                    );
                }

                if (!response.body) {
                    throw new Error(
                        "ReadableStream not supported in this browser.",
                    );
                }

                const reader = response.body.getReader();
                const decoder = new TextDecoder("utf-8");
                let buffer = "";
                let fullText = "";

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    const chunk = decoder.decode(value, { stream: true });
                    fullText += chunk;
                    buffer += chunk;
                    const lines = buffer.split("\n");
                    buffer = lines.pop() || "";
                    lines.forEach((line) => {
                        if (line.trim()) onLog(line);
                    });
                }

                if (buffer.trim()) onLog(buffer.trim());

                await fetchMachines();

                const succeeded =
                    fullText.includes("INSTALL_STATUS:SUCCESS");
                return { success: succeeded };
            } catch (err) {
                setError(
                    err instanceof Error
                        ? err.message
                        : "Failed to prepare machine",
                );
                throw err;
            }
        },
        [fetchMachines],
    );

    const deleteMachine = useCallback(async (id: string): Promise<void> => {
        setError(null);
        const response = await fetch(`${BASE_URL}/machine/${id}`, {
            method: "DELETE",
            credentials: "include",
        });
        if (!response.ok) {
            const payload = await response.json().catch(() => null);
            throw new Error(
                payload?.error || "Failed to delete machine",
            );
        }
        setMachines((prev) => prev.filter((m) => m._id !== id));
    }, []);

    return (
        <MachinesContext.Provider
            value={{
                machines,
                loading,
                error,
                fetchMachines,
                addMachine,
                testMachine,
                prepareMachine,
                deleteMachine,
            }}
        >
            {children}
        </MachinesContext.Provider>
    );
};

export default MachinesProvider;