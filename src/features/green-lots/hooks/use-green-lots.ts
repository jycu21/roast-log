import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../../shared/api/client";
import type {
  GreenLot,
  GreenLotSort,
  PatchGreenLotRequest,
  CreateGreenLotRequest,
} from "../../../shared/api/contracts";

/**
 * Green lots, over REST, from the table the planner reads.
 *
 * There is no second copy anywhere in this feature: no cache of lots, no
 * client-side merge of a saved lot into a list, no local defaults for a missing
 * density. A save refetches, because the server is the one that knows.
 */

const message = (reason: unknown) =>
  reason instanceof Error ? reason.message : "Unknown REST failure.";

export function useGreenLots(sort?: GreenLotSort) {
  const key = JSON.stringify(sort ?? null);
  const stable = useMemo(() => JSON.parse(key) as GreenLotSort | null, [key]);
  const [lots, setLots] = useState<GreenLot[]>([]);
  const [processVocabulary, setProcessVocabulary] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const read = await api.lots(stable ?? undefined);
      setLots(read.lots);
      setProcessVocabulary(read.processVocabulary);
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error(message(reason)));
    } finally {
      setLoading(false);
    }
  }, [stable]);

  useEffect(() => {
    void load();
  }, [load]);

  return { lots, processVocabulary, loading, error, reload: load };
}

export function useGreenLot(lotId: string | undefined) {
  const [lot, setLot] = useState<GreenLot | null>(null);
  const [processVocabulary, setProcessVocabulary] = useState<string[]>([]);
  const [loading, setLoading] = useState(lotId !== undefined);
  const [error, setError] = useState<Error | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    setMissing(false);
    try {
      // With no lot, the vocabulary still has to come from somewhere — and the
      // list is where the server publishes it.
      const read = lotId === undefined ? await api.lots() : await api.lot(lotId);
      setProcessVocabulary(read.processVocabulary);
      setLot("lot" in read ? read.lot : null);
    } catch (reason) {
      if (reason instanceof Error && "status" in reason && reason.status === 404)
        setMissing(true);
      else setError(reason instanceof Error ? reason : new Error(message(reason)));
    } finally {
      setLoading(false);
    }
  }, [lotId]);

  useEffect(() => {
    setLoading(lotId !== undefined);
    void load();
  }, [load, lotId]);

  return { lot, processVocabulary, loading, error, missing, reload: load };
}

/** One write path for the sheet, so create and edit cannot drift apart. */
export function saveGreenLot(
  lotId: string | undefined,
  body: CreateGreenLotRequest & PatchGreenLotRequest,
) {
  return lotId === undefined ? api.createLot(body) : api.patchLot(lotId, body);
}
