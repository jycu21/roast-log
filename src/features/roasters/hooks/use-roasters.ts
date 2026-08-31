import { useCallback, useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import type {
  CreateMachineRequest,
  Machine,
  MachineBatchProfileSummary,
  PatchMachineRequest,
} from "../../../shared/api/contracts";

/**
 * Durable machine catalogue read used by both planning and Roasters, plus the
 * three ways it changes.
 *
 * A save REFETCHES rather than merging the answer into the list. `roastCount`
 * and `lastUsedAt` are derived from the log, and a locally patched row would be
 * the client asserting numbers only the server can count.
 */
export function useRoasters() {
  const [roasters, setRoasters] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRoasters(await api.machines());
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason
          : new Error("Could not load the machine catalogue."),
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const add = useCallback(
    async (body: CreateMachineRequest) => {
      const created = await api.addMachine(body);
      await load();
      return created;
    },
    [load],
  );

  const save = useCallback(
    async (machineId: string, body: PatchMachineRequest) => {
      const saved = await api.patchMachine(machineId, body);
      await load();
      return saved;
    },
    [load],
  );

  /** Refused by the server for a machine that ran roasts. Retire that one. */
  const remove = useCallback(
    async (machineId: string) => {
      await api.deleteMachine(machineId);
      await load();
    },
    [load],
  );

  return { roasters, loading, error, reload: load, add, save, remove };
}

export function useMachineProfiles(machineId: string | null) {
  const [profiles, setProfiles] = useState<MachineBatchProfileSummary[]>([]);
  const [loading, setLoading] = useState(machineId !== null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!machineId) {
      setProfiles([]);
      setLoading(false);
      return;
    }
    let current = true;
    setLoading(true);
    setError(null);
    void api
      .profilesFor(machineId)
      .then((rows) => {
        if (current) setProfiles(rows);
      })
      .catch((reason: unknown) => {
        if (!current) return;
        setError(
          reason instanceof Error
            ? reason
            : new Error("Could not load this machine's batch profiles."),
        );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [machineId]);

  return { profiles, loading, error };
}
