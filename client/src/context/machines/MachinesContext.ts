import type { MachinesContextType } from "@/types";
import { createContext, useContext } from "react";

export const MachinesContext = createContext<MachinesContextType>({
    machines: [],
    loading: false,
    error: null,
    fetchMachines: () => Promise.resolve(),
    addMachine: () => Promise.reject(new Error("MachinesProvider not mounted")),
    testMachine: () => Promise.reject(new Error("MachinesProvider not mounted")),
    prepareMachine: () =>
        Promise.reject(new Error("MachinesProvider not mounted")),
    deleteMachine: () => Promise.reject(new Error("MachinesProvider not mounted")),
});

export const useMachines = () => useContext(MachinesContext);