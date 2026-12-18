import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";

/** GET a resource, optionally re-polling. Keeps the last good data while refreshing. */
export function useApi<T>(path: string | null, pollMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path));
  const alive = useRef(true);
  const latest = useRef(0); // request sequence: a slower, older response must never overwrite a newer one

  const load = useCallback(async () => {
    if (!path) return;
    const seq = ++latest.current;
    try {
      const body = await api<T>(path);
      if (alive.current && seq === latest.current) {
        setData(body);
        setError(null);
      }
    } catch (e) {
      if (alive.current && seq === latest.current) setError(e);
    } finally {
      if (alive.current && seq === latest.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    alive.current = true;
    setLoading(Boolean(path));
    void load();
    if (!pollMs || !path) return () => { alive.current = false; };
    const timer = setInterval(() => void load(), pollMs);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [load, path, pollMs]);

  return { data, error, loading, reload: load };
}
