import type { ProjectType } from "@/types";

export function formatDate(value?: string | Date | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatNumber(value = 0): string {
  return new Intl.NumberFormat().format(value ?? 0);
}

export function formatProjectPort(type: ProjectType, port?: number | null): string {
  if (type === "react" || type === "static") return "N/A";
  return typeof port === "number" && Number.isInteger(port) && port > 0 && port <= 65535
    ? String(port)
    : "N/A";
}
