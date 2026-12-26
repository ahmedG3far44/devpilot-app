import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Paginated } from "@/types";

export const ADMIN_PAGE_SIZE = 10;

export function useAdminList<T, Extra extends object = object>(path: string, filters = "", delay = 0) {
  const [result, setResult] = useState<(Paginated<T> & Extra) | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const params = new URLSearchParams(filters);
    params.set("page", String(page));
    params.set("limit", String(ADMIN_PAGE_SIZE));
    const timer = setTimeout(async () => {
      try {
        const response = await api<Paginated<T> & Extra>(`${path}?${params}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, response.pagination.pages);
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setResult(response);
        setLoading(false);
      } catch (err) {
        if (controller.signal.aborted) return;
        setResult(null);
        setError(err instanceof Error ? err.message : "Could not load results");
        setLoading(false);
      }
    }, delay);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [delay, filters, page, path, revision]);

  return { result, setPage, loading, error, reload: () => setRevision((previous) => previous + 1) };
}
