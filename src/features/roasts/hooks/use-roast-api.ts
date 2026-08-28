import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../../shared/api/client";
import type {
  RoastContext,
  RoastDetailRest,
  RoastListRequest,
  RoastListResponse,
} from "../../../shared/api/contracts";

const message = (reason: unknown) =>
  reason instanceof Error ? reason.message : "Unknown REST failure.";

export function useRoastList(input: RoastListRequest) {
  const key = JSON.stringify(input);
  const stable = useMemo(() => JSON.parse(key) as RoastListRequest, [key]);
  const [data, setData] = useState<RoastListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.roasts(stable);
      setData(next);
      return next;
    } catch (reason) {
      const failure = reason instanceof Error ? reason : new Error(message(reason));
      setError(failure);
      throw failure;
    } finally {
      setLoading(false);
    }
  }, [stable]);

  useEffect(() => {
    void load().catch(() => undefined);
  }, [load]);

  const loadMore = useCallback(async () => {
    if (!data?.pageInfo.hasNextPage || !data.pageInfo.endCursor) return;
    setLoading(true);
    try {
      const next = await api.roasts({ ...stable, after: data.pageInfo.endCursor });
      setData({ ...next, rows: [...data.rows, ...next.rows] });
    } catch (reason) {
      setError(new Error(message(reason)));
    } finally {
      setLoading(false);
    }
  }, [data, stable]);

  return { data, loading, error, reload: load, loadMore };
}

export function useRoastDetail(roastId: string | null) {
  const [data, setData] = useState<RoastDetailRest | null>(null);
  const [loading, setLoading] = useState(roastId !== null);
  const [error, setError] = useState<Error | null>(null);
  const load = useCallback(async () => {
    if (!roastId) return null;
    setLoading(true);
    setError(null);
    try {
      const next = await api.roast(roastId);
      setData(next);
      return next;
    } catch (reason) {
      const failure = reason instanceof Error ? reason : new Error(message(reason));
      setError(failure);
      throw failure;
    } finally {
      setLoading(false);
    }
  }, [roastId]);
  useEffect(() => {
    setData(null);
    void load().catch(() => undefined);
  }, [load]);
  return { data, loading, error, reload: load, setData };
}

export function useRoastContext() {
  const [data, setData] = useState<RoastContext | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.roastContext();
      setData(next);
      return next;
    } catch (reason) {
      const failure = reason instanceof Error ? reason : new Error(message(reason));
      setError(failure);
      throw failure;
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load().catch(() => undefined);
  }, [load]);
  return { data, error, loading, reload: load };
}
