import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { api } from "../../../shared/api/client";
import {
  CuppingDraftSchema,
  type CuppingDraft,
  type CuppingDraftSummary,
  type CuppingForm,
  type RoastRecord,
  type RoastSummary,
  type RoastVerdict,
  type TastingNote,
} from "../../../shared/api/contracts";
import { type ResourceSpec, useResource } from "../../../shared/lib/use-resource";
import { LoadFailed, PageBand, errorStyle, h2Style } from "../../../shared/ui/poster/page";
import { restDays } from "../../../entities/roast-log/maths";
import { BLANK, formatDay, scoreText, shortDay } from "../../../entities/roast-log/display";
import { FLAVOUR_WHEEL } from "../../../entities/roast-log/flavour-wheel";
import {
  ATTRIBUTES,
  NOTE_LIMIT,
  addNote,
  attributesOf,
  colourOf,
  faded,
  familyCounts,
  pathOf,
  penaltyOf,
  scoreOf,
  textOn,
  toggleUpToTwo,
  wheelLabel,
  wheelMatches,
  wheelSegments,
  workingLine,
  type AttributeKey,
} from "../lib/cupping-form";
import { localDay } from "../../../shared/lib/local-day";
import { RestedBadge } from "../../../shared/ui/poster/list-parts";
import { notCupped, restedDays } from "../lib/cupping-list";
import { cuppingListResource } from "./cupping-list-page";

const today = () => localDay(new Date());

const TASTES = [["SWEET", "Sweet"], ["SOUR", "Sour"], ["SALTY", "Salty"], ["BITTER", "Bitter"], ["UMAMI", "Umami"]] as const;
const FEELS = [["ROUGH", "Rough"], ["OILY", "Oily"], ["SMOOTH", "Smooth"], ["MOUTH_DRYING", "Mouth-drying"], ["METALLIC", "Metallic"]] as const;
const VERDICTS: readonly (readonly [RoastVerdict, string])[] = [
  ["ULTRA_LIGHT", "Ultra light"], ["LIGHT", "Light"], ["MEDIUM", "Medium"], ["MEDIUM_DARK", "Medium dark"], ["DARK", "Dark"], ["TOO_DARK", "Too dark"],
];
const TARGETS = { aroma: "Fragrance & aroma", flavour: "Flavor & aftertaste" } as const;
type Target = keyof typeof TARGETS;

const pickedChip: CSSProperties = { background: "var(--ink-text)", color: "var(--paper)" };
const underlineInput: CSSProperties = {
  width: "100%", boxSizing: "border-box", height: 36, border: 0, borderBottom: "1px solid #C9C7BE", background: "transparent",
  fontFamily: "inherit", fontSize: 15, color: "var(--ink)", outline: "none",
};

const DRAFT_DEBOUNCE_MS = 450;
const draftKey = (roastId: string) => `roast-log:cupping-draft:${roastId}`;

const readLocalDraft = (roastId: string): CuppingDraft | null => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(draftKey(roastId));
    if (!raw) return null;
    const parsed = CuppingDraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const writeLocalDraft = (roastId: string, draft: CuppingDraft) => {
  try {
    if (typeof window !== "undefined" && window.localStorage)
      window.localStorage.setItem(draftKey(roastId), JSON.stringify(draft));
  } catch { /* ignore storage quota or private-mode errors */ }
};

const removeLocalDraft = (roastId: string) => {
  try {
    if (typeof window !== "undefined" && window.localStorage)
      window.localStorage.removeItem(draftKey(roastId));
  } catch { /* ignore */ }
};

const summaryOfDraft = (draft: CuppingDraft): CuppingDraftSummary => ({
  scoredCount: Object.values(draft.attributes).filter((v) => v !== null).length,
  updatedAt: draft.updatedAt ?? null,
});

const pickStartingDraft = (roast: RoastRecord): { draft: CuppingDraft | null; syncLocal: boolean } => {
  const server = roast.cuppingDraft ?? null;
  const local = readLocalDraft(roast.id);
  if (local === null) return { draft: server, syncLocal: false };
  if (server === null) return { draft: local, syncLocal: true };
  if ((local.updatedAt ?? "") > (server.updatedAt ?? "")) return { draft: local, syncLocal: true };
  return { draft: server, syncLocal: false };
};

export const cuppingResource = (roastId: string) =>
  ({ key: `cupping:${roastId}`, load: () => api.roastRecord(roastId) }) satisfies ResourceSpec<unknown>;

/**
 * Cupping several roasts at one table: every roast not cupped yet sits in a row
 * across the top. Each roast's form stays open once visited and auto-saves its
 * draft to the server, so moving between them or reloading keeps what was picked;
 * Save & go next goes on to the next one not saved.
 */
export function CuppingPage({ roastId }: { roastId: string }) {
  const navigate = useNavigate();
  const list = useResource(cuppingListResource.load, cuppingListResource.key);
  const [table, setTable] = useState<readonly RoastSummary[] | null>(null);
  const [visited, setVisited] = useState<readonly string[]>([roastId]);
  const [saved, setSaved] = useState<ReadonlyMap<string, number>>(new Map());
  const [drafts, setDrafts] = useState<ReadonlyMap<string, CuppingDraftSummary>>(new Map());
  const flushers = useRef<Map<string, () => Promise<void>>>(new Map());

  if (table === null && list.resource.state === "ready") {
    const waiting = [...notCupped(list.resource.data)].reverse();
    const initial = waiting.some((roast) => roast.id === roastId) ? waiting : [];
    setTable(initial);
    if (initial.length > 0) {
      const next = new Map<string, CuppingDraftSummary>();
      for (const roast of initial) {
        const local = readLocalDraft(roast.id);
        if (roast.cuppingDraftSummary) next.set(roast.id, roast.cuppingDraftSummary);
        else if (local) next.set(roast.id, summaryOfDraft(local));
      }
      if (next.size > 0) setDrafts(next);
    }
  }
  if (!visited.includes(roastId)) setVisited([...visited, roastId]);

  const ids = (table ?? []).map((roast) => roast.id);
  const after = (id: string, done: ReadonlyMap<string, number>) => {
    const at = ids.indexOf(id);
    return [...ids.slice(at + 1), ...ids.slice(0, Math.max(at, 0))].find((other) => !done.has(other)) ?? null;
  };
  const open = (id: string) => void navigate({ to: "/cupping/new", search: { roast: id }, replace: true });
  const setDraftSummary = useCallback((id: string, summary: CuppingDraftSummary | null) => {
    setDrafts((current) => {
      const next = new Map(current);
      if (summary === null) next.delete(id);
      else next.set(id, summary);
      return next;
    });
  }, []);
  const registerFlusher = useCallback((id: string, flusher: (() => Promise<void>) | null) => {
    if (flusher === null) flushers.current.delete(id);
    else flushers.current.set(id, flusher);
  }, []);
  const flushOthers = useCallback(async (exceptId?: string) => {
    const jobs: Promise<void>[] = [];
    for (const [id, flush] of flushers.current.entries()) {
      if (id !== exceptId) jobs.push(flush());
    }
    await Promise.allSettled(jobs);
  }, []);
  const onSaved = async (record: RoastRecord, goOn: boolean) => {
    const done = new Map(saved).set(record.id, record.cupping?.score ?? 0);
    setSaved(done);
    setDraftSummary(record.id, null);
    const next = goOn ? after(record.id, done) : null;
    if (next !== null) {
      open(next);
    } else {
      await flushOthers(record.id);
      void navigate({ to: "/roasts/$roastId", params: { roastId: record.id } });
    }
  };

  return (
    <>
      {ids.length > 1 ? <CuppingTable roasts={table ?? []} current={roastId} saved={saved} drafts={drafts} onPick={open} /> : null}
      {visited.map((id) => (
        <div key={id} style={{ display: id === roastId ? "contents" : "none" }}>
          <CuppingRoast
            roastId={id}
            active={id === roastId}
            hasNext={after(id, saved) !== null}
            onSaved={onSaved}
            onDraftChange={setDraftSummary}
            registerFlusher={registerFlusher}
          />
        </div>
      ))}
    </>
  );
}


const CARD_STEP = 10;
const smooth = (): ScrollBehavior =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

/** The roasts being cupped, in one row that slides: arrows on a wide screen, a swipe on a phone. */
function CuppingTable({ roasts, current, saved, drafts, onPick }: {
  roasts: readonly RoastSummary[];
  current: string;
  saved: ReadonlyMap<string, number>;
  drafts: ReadonlyMap<string, CuppingDraftSummary>;
  onPick: (id: string) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ first: 0, last: Math.min(roasts.length, 1) - 1 });
  const measure = useCallback(() => {
    const el = track.current;
    const card = el?.firstElementChild as HTMLElement | null;
    if (!el || !card || card.offsetWidth === 0) return;
    const step = card.offsetWidth + CARD_STEP;
    const first = Math.round(el.scrollLeft / step);
    const fits = Math.max(1, Math.floor((el.clientWidth + CARD_STEP) / step));
    setView({ first, last: Math.min(roasts.length, first + fits) - 1 });
  }, [roasts.length]);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);
  // The roast being cupped stays in view, as when Save & go next moves on.
  useEffect(() => {
    const card = track.current?.querySelector<HTMLElement>(`[data-roast="${CSS.escape(current)}"]`);
    card?.scrollIntoView?.({ behavior: smooth(), block: "nearest", inline: "nearest" });
  }, [current]);
  const page = (direction: 1 | -1) => {
    const el = track.current;
    if (el) el.scrollBy?.({ left: direction * Math.max(el.clientWidth - 60, 100), behavior: smooth() });
  };
  const atStart = view.first <= 0, atEnd = view.last >= roasts.length - 1;
  return (
    <section aria-label="Roasts on the cupping table" style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>Cupping table <span style={{ fontWeight: 400, color: "var(--muted)" }}>· {roasts.length} roasts</span></span>
        {atStart && atEnd ? null : (
          <span className="cup-arrows" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span className="lbl">{view.first + 1}–{view.last + 1} of {roasts.length}</span>
            <button type="button" className="cup-arrow" aria-label="Earlier roasts" disabled={atStart} onClick={() => page(-1)}>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M11 3L5 9l6 6" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
            <button type="button" className="cup-arrow" aria-label="Later roasts" disabled={atEnd} onClick={() => page(1)}>
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M7 3l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
            </button>
          </span>
        )}
      </div>
      <div ref={track} className="cup-track" onScroll={measure}>
        {roasts.map((roast) => {
          const on = roast.id === current;
          const score = saved.get(roast.id);
          const draft = score === undefined ? drafts.get(roast.id) : undefined;
          const bg = on ? "var(--lime)" : score !== undefined ? "var(--green-light)" : draft !== undefined ? "var(--lime-soft)" : "var(--card)";
          const shadow = on ? "inset 0 0 0 1.5px var(--ink)" : draft !== undefined && score === undefined ? "inset 0 0 0 1px var(--line)" : "none";
          return (
            <button key={roast.id} data-roast={roast.id} type="button" aria-pressed={on} onClick={() => onPick(roast.id)} className="grain cup-card"
              style={{ background: bg, boxShadow: shadow }}>
              <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 20, fontWeight: 500, letterSpacing: "-.02em" }}>{roast.number}</span>
                <RestedBadge days={restedDays(roast, today())} />
              </span>
              <span style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{roast.lotTitle}</span>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                <span style={{ color: "#3A403C", whiteSpace: "nowrap" }}>{roast.chargeGrams === null ? BLANK : `${Math.round(roast.chargeGrams)} g`} · {shortDay(roast.roastDate)}</span>
                <span style={{ fontWeight: 600 }}>
                  {score !== undefined ? scoreText(score) : draft !== undefined ? `Draft · ${draft.scoredCount}/8` : BLANK}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function CuppingRoast({ roastId, active, hasNext, onSaved, onDraftChange, registerFlusher }: {
  roastId: string;
  active: boolean;
  hasNext: boolean;
  onSaved: (record: RoastRecord, goOn: boolean) => Promise<void>;
  onDraftChange: (id: string, summary: CuppingDraftSummary | null) => void;
  registerFlusher: (id: string, flusher: (() => Promise<void>) | null) => void;
}) {
  const spec = cuppingResource(roastId);
  const { resource, reload, replace } = useResource(spec.load, spec.key);
  const [resetTick, setResetTick] = useState(0);
  const [forcedAgain, setForcedAgain] = useState<boolean | null>(null);
  if (resource.state === "loading") return null;
  if (resource.state === "failed") return <LoadFailed error={resource.error} retry={() => void reload()} />;
  const roast = resource.data;
  const starting = forcedAgain === null ? pickStartingDraft(roast) : { draft: null, syncLocal: false };
  const again = forcedAgain ?? starting.draft?.again ?? false;
  return (
    <CuppingEditor
      key={`${resetTick}:${again ? "again" : "saved"}`}
      roast={roast}
      active={active}
      again={again}
      initialDraft={starting.draft}
      syncLocalOnMount={starting.syncLocal}
      cupAgain={() => {
        removeLocalDraft(roast.id);
        setForcedAgain(true);
        setResetTick((n) => n + 1);
      }}
      onDiscarded={(cleared) => {
        replace(cleared);
        setForcedAgain(false);
        setResetTick((n) => n + 1);
        onDraftChange(roast.id, null);
      }}
      hasNext={hasNext}
      onSaved={onSaved}
      onDraftChange={onDraftChange}
      registerFlusher={registerFlusher}
    />
  );
}

type DraftState = "none" | "saving" | "saved" | "error";

function CuppingEditor({ roast, active, again, initialDraft, syncLocalOnMount, cupAgain, onDiscarded, hasNext, onSaved, onDraftChange, registerFlusher }: {
  roast: RoastRecord;
  active: boolean;
  again: boolean;
  initialDraft: CuppingDraft | null;
  syncLocalOnMount: boolean;
  cupAgain: () => void;
  onDiscarded: (cleared: RoastRecord) => void;
  hasNext: boolean;
  onSaved: (record: RoastRecord, goOn: boolean) => Promise<void>;
  onDraftChange: (id: string, summary: CuppingDraftSummary | null) => void;
  registerFlusher: (id: string, flusher: (() => Promise<void>) | null) => void;
}) {
  // Cupping again on a later day starts blank and keeps the saved cupping; otherwise this corrects it.
  const was = again ? null : roast.cupping;
  const start = initialDraft ?? was;
  const fromEarlierDay = roast.cupping !== null && roast.cupping.cuppedOn !== today();
  const [cuppedOn] = useState(start?.cuppedOn ?? today());
  const [cups, setCups] = useState<1 | 5>(start?.cups ?? 1);
  const [scores, setScores] = useState(initialDraft ? initialDraft.attributes : attributesOf(was));
  const [nonUniform, setNonUniform] = useState(start?.nonUniform ?? 0);
  const [defective, setDefective] = useState(start?.defective ?? 0);
  const [notes, setNotes] = useState<Record<Target, TastingNote[]>>({ aroma: start?.aroma ?? [], flavour: start?.flavour ?? [] });
  const [intensity, setIntensity] = useState({
    fragrance: start?.fragranceIntensity ?? null, aroma: start?.aromaIntensity ?? null, flavour: start?.flavourIntensity ?? null,
    aftertaste: start?.aftertasteIntensity ?? null, mouthfeel: start?.mouthfeelIntensity ?? null,
  });
  const rate = (key: keyof typeof intensity) => (n: number) => setIntensity((now) => ({ ...now, [key]: n }));
  const [acidity, setAcidity] = useState(start?.acidity ?? null);
  const [acidityWords, setAcidityWords] = useState(start?.acidityWords ?? "");
  const [sweetness, setSweetness] = useState(start?.sweetness ?? null);
  const [sweetnessWords, setSweetnessWords] = useState(start?.sweetnessWords ?? "");
  const [mainTastes, setMainTastes] = useState<CuppingForm["mainTastes"]>(start?.mainTastes ?? []);
  const [mouthfeel, setMouthfeel] = useState<CuppingForm["mouthfeel"]>(start?.mouthfeel ?? []);
  const [verdict, setVerdict] = useState<RoastVerdict | null>(start?.verdict ?? null);
  const [overall, setOverall] = useState(start?.overallImpression ?? "");
  const [nextRoast, setNextRoast] = useState(initialDraft ? initialDraft.nextRoast : (roast.nextRoast ?? ""));
  const [agtron, setAgtron] = useState(
    initialDraft?.agtron ?? { bean: roast.colour.bean?.toString() ?? "", ground: roast.colour.ground?.toString() ?? "" },
  );
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [draftState, setDraftState] = useState<DraftState>(initialDraft ? (syncLocalOnMount ? "saving" : "saved") : "none");

  const draftPayload: CuppingDraft = {
    cuppedOn,
    cups,
    attributes: scores,
    nonUniform: cups === 5 ? nonUniform : 0,
    defective: cups === 5 ? defective : 0,
    fragranceIntensity: intensity.fragrance,
    aromaIntensity: intensity.aroma,
    flavourIntensity: intensity.flavour,
    aftertasteIntensity: intensity.aftertaste,
    mouthfeelIntensity: intensity.mouthfeel,
    aroma: notes.aroma,
    flavour: notes.flavour,
    acidity,
    acidityWords,
    sweetness,
    sweetnessWords,
    mainTastes,
    mouthfeel,
    verdict,
    overallImpression: overall,
    nextRoast,
    agtron,
    again,
  };
  const serialized = JSON.stringify(draftPayload);
  const initialSerialized = useRef(serialized);
  const latestDraft = useRef(draftPayload);
  latestDraft.current = draftPayload;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);
  const pendingSyncRef = useRef(syncLocalOnMount);
  const savingFinalRef = useRef(false);

  const pushDraftToServer = useCallback(async (payload: CuppingDraft) => {
    if (savingFinalRef.current) return;
    const seq = ++seqRef.current;
    pendingSyncRef.current = false;
    setDraftState("saving");
    try {
      const savedRecord = await api.saveCuppingDraft(roast.id, payload);
      if (seq !== seqRef.current || savingFinalRef.current) return;
      if (savedRecord.cuppingDraft) writeLocalDraft(roast.id, savedRecord.cuppingDraft);
      onDraftChange(roast.id, savedRecord.cuppingDraftSummary ?? summaryOfDraft(payload));
      setDraftState("saved");
    } catch {
      if (seq !== seqRef.current || savingFinalRef.current) return;
      setDraftState("error");
    }
  }, [onDraftChange, roast.id]);

  const flushDraft = useCallback(async () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!pendingSyncRef.current || savingFinalRef.current) return;
    await pushDraftToServer(latestDraft.current);
  }, [pushDraftToServer]);

  useEffect(() => {
    registerFlusher(roast.id, flushDraft);
    return () => {
      registerFlusher(roast.id, null);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [flushDraft, registerFlusher, roast.id]);

  // If a newer local fallback was found on mount, sync it to the server right away.
  useEffect(() => {
    if (initialDraft) onDraftChange(roast.id, summaryOfDraft(initialDraft));
    if (syncLocalOnMount) void pushDraftToServer(latestDraft.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per mounted editor
  }, []);

  // Auto-save whenever any field changes: instant local fallback + debounced server PUT.
  useEffect(() => {
    if (serialized === initialSerialized.current || savingFinalRef.current) return;
    const stamped: CuppingDraft = { ...latestDraft.current, updatedAt: new Date().toISOString() };
    writeLocalDraft(roast.id, stamped);
    onDraftChange(roast.id, summaryOfDraft(stamped));
    pendingSyncRef.current = true;
    setDraftState("saving");
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void pushDraftToServer(latestDraft.current);
    }, DRAFT_DEBOUNCE_MS);
  }, [onDraftChange, pushDraftToServer, roast.id, serialized]);

  // Flush immediately when switching away to another coffee on the cupping table or leaving the tab.
  const prevActive = useRef(active);
  useEffect(() => {
    if (prevActive.current && !active) void flushDraft();
    prevActive.current = active;
  }, [active, flushDraft]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void flushDraft(); };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flushDraft]);

  const discardDraft = async () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    seqRef.current += 1;
    pendingSyncRef.current = false;
    removeLocalDraft(roast.id);
    try {
      const cleared = await api.clearCuppingDraft(roast.id);
      onDiscarded(cleared);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const result = scoreOf(scores, cups, nonUniform, defective);
  const rest = restDays(roast.roastDate, cuppedOn);
  const noteProps = (target: Target) => ({
    section: TARGETS[target],
    notes: notes[target],
    onAdd: (note: TastingNote) =>
      setNotes((current) => ({ ...current, [target]: addNote(current[target], note) })),
    onRemove: (word: string) =>
      setNotes((current) => ({ ...current, [target]: current[target].filter((note) => note.word !== word) })),
  });

  const save = async (goOn: boolean) => {
    if (result === null) return setMissing(true);
    const reading = (text: string) => { const t = text.trim(); const n = Number(t); return t === "" ? null : Number.isFinite(n) && n > 0 ? n : undefined; };
    const colour = { bean: reading(agtron.bean), ground: reading(agtron.ground) };
    if (colour.bean === undefined || colour.ground === undefined) return setError("Enter Agtron as a number above 0, or leave it blank.");
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    seqRef.current += 1;
    pendingSyncRef.current = false;
    savingFinalRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const record = await api.saveCupping(roast.id, {
        cuppedOn, cups, attributes: scores as CuppingForm["attributes"], nonUniform: cups === 5 ? nonUniform : 0,
        defective: cups === 5 ? defective : 0, aroma: notes.aroma, flavour: notes.flavour,
        fragranceIntensity: intensity.fragrance, aromaIntensity: intensity.aroma, flavourIntensity: intensity.flavour,
        aftertasteIntensity: intensity.aftertaste, mouthfeelIntensity: intensity.mouthfeel,
        acidity, acidityWords, sweetness, sweetnessWords, mainTastes, mouthfeel, verdict, overallImpression: overall, nextRoast,
        colour: { bean: colour.bean, ground: colour.ground },
      });
      removeLocalDraft(roast.id);
      setDraftState("none");
      setSaving(false);
      await onSaved(record, goOn);
    } catch (reason) {
      savingFinalRef.current = false;
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  };

  return (
    <>
      <PageBand
        above={<Link to="/roasts/$roastId" params={{ roastId: roast.id }} className="lbl">{roast.number} · {roast.lotTitle} /</Link>}
        title="Cupping"
        below={`${formatDay(cuppedOn)} · roasted ${shortDay(roast.roastDate)}${rest === null ? "" : ` · ${rest} days rest`}`}
        status={draftState === "none" ? undefined : (
          <span role="status" style={{ fontSize: 13, color: draftState === "error" ? "var(--error)" : "var(--muted)", whiteSpace: "nowrap" }}>
            {draftState === "saving" ? "Saving draft… "
              : draftState === "error" ? "Saved locally "
              : "Draft saved "}
            (
            {draftState === "error" ? (
              <>
                <button type="button" onClick={() => void pushDraftToServer(latestDraft.current)}
                  style={{ border: 0, background: "transparent", padding: 0, fontFamily: "inherit", fontSize: "inherit", color: "var(--ink)", textDecoration: "underline", cursor: "pointer" }}>
                  retry
                </button>
                {" · "}
              </>
            ) : null}
            <button type="button" aria-label="Discard draft" onClick={() => void discardDraft()}
              style={{ border: 0, background: "transparent", padding: 0, fontFamily: "inherit", fontSize: "inherit", color: "inherit", textDecoration: "underline", cursor: "pointer" }}>
              discard
            </button>
            )
          </span>
        )}
        actions={
          <>
            <Link to="/roasts/$roastId" params={{ roastId: roast.id }} className="btn2">Cancel</Link>
            {hasNext ? (
              <>
                <button type="button" className="btn2" disabled={saving} onClick={() => void save(false)}>Save</button>
                <button type="button" className="btn" disabled={saving} onClick={() => void save(true)}>Save &amp; go next</button>
              </>
            ) : (
              <button type="button" className="btn" disabled={saving} onClick={() => void save(false)}>Save cupping</button>
            )}
          </>
        }
      />
      {error ? <p role="alert" style={errorStyle}>{error}</p> : null}
      {fromEarlierDay && roast.cupping ? (
        <p className="plan-callout" role="status" style={{ margin: 0, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
          {again
            ? <span>A new cupping for today. The {formatDay(roast.cupping.cuppedOn)} cupping is kept.</span>
            : <>
                <span>You're correcting the {formatDay(roast.cupping.cuppedOn)} cupping.</span>
                <button type="button" className="btn2" onClick={cupAgain}>Cup again today</button>
              </>}
        </p>
      ) : null}

      <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div className="card" style={{ flex: "3 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <h2 style={h2Style}>Scoring</h2>
              <span className="lbl">SCA-104 · 1 to 9</span>
            </div>
            <div role="radiogroup" aria-label="Cups" style={{ display: "flex", background: "var(--line-soft)", borderRadius: 999, padding: 4 }}>
              {([[1, "One cup"], [5, "5-cup set"]] as const).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={cups === value} onClick={() => setCups(value)}
                  style={{ height: 36, padding: "0 16px", border: 0, borderRadius: 999, fontSize: 13, cursor: "pointer", background: cups === value ? "var(--ink-text)" : "transparent", color: cups === value ? "var(--paper)" : "var(--ink-text)" }}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {ATTRIBUTES.map(([key, name]) => (
              <AttributeRow key={key} name={name} value={scores[key]} missing={missing && scores[key] === null}
                onPick={(n) => setScores((current) => ({ ...current, [key as AttributeKey]: n }))} />
            ))}
          </div>
          {missing && result === null ? <p role="alert" style={errorStyle}>Pick a score for every attribute.</p> : null}
          {cups === 5 ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 12, borderTop: "1px solid var(--line-soft)", paddingTop: 14 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="lbl">Non-uniform cups · −2 each</span>
                <input className="in" type="number" inputMode="numeric" min={0} max={5} value={nonUniform} onChange={(event) => setNonUniform(Math.min(5, Math.max(0, Number(event.target.value) || 0)))} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="lbl">Defective cups · −4 each</span>
                <input className="in" type="number" inputMode="numeric" min={0} max={5} value={defective} onChange={(event) => setDefective(Math.min(5, Math.max(0, Number(event.target.value) || 0)))} />
              </label>
            </div>
          ) : null}
        </div>
        <aside style={{ flex: "2 1 340px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 24 }}>
          <div className="grain" style={{ background: "var(--green-light)", color: "var(--ink)", padding: 22, minHeight: 300, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <span style={{ fontSize: 20, fontWeight: 600 }}>SCORE</span>
              {rest === null ? null : (
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".05em" }}>RESTED</span>
                  <span aria-label={`Rested ${rest} days`} style={{ width: 48, height: 48, border: "1.5px solid rgba(22,21,18,.45)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 500 }}>{rest}d</span>
                </span>
              )}
            </div>
            <span style={{ fontSize: 120, lineHeight: 0.8, fontWeight: 500, letterSpacing: "-.055em" }}>{result === null ? BLANK : scoreText(result.score)}</span>
            <span style={{ fontSize: 13, lineHeight: 1.5 }}>
              {result === null ? null : <>{workingLine(result.sum, result.raw, penaltyOf(cups, nonUniform, defective))}<br /></>}
              Rounded to nearest 0.25
            </span>
          </div>
          <section aria-labelledby="agtron-title" className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <h2 id="agtron-title" style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Agtron</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 12 }}>
              {([["bean", "Whole bean"], ["ground", "Ground"]] as const).map(([key, label]) => (
                <label key={key} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <span className="lbl">{label}</span>
                  <input className="in" inputMode="decimal" value={agtron[key]} onChange={(event) => setAgtron((a) => ({ ...a, [key]: event.target.value }))} />
                </label>
              ))}
            </div>
          </section>
        </aside>
      </section>

      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h2 style={h2Style}>Descriptive</h2>
          <span className="lbl">SCA-103</span>
        </div>
        {/* Laid out in the order of the SCA-103 descriptive form. */}
        <div className="grain" style={{ background: "var(--lime-soft)", padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 16, fontWeight: 500, color: "var(--ink-text)" }}>Roast level</span>
            <span style={{ fontSize: 13, color: "var(--ink)" }}>Personal reference · not part of SCA scoring</span>
          </div>
          <div role="radiogroup" aria-label="Roast level" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(110px,1fr))", gap: 6 }}>
            {VERDICTS.map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={verdict === value} onClick={() => setVerdict(verdict === value ? null : value)}
                style={{ height: 48, border: 0, borderRadius: 3, fontSize: 14, cursor: "pointer", ...(verdict === value ? pickedChip : { background: "var(--lime-soft)", color: "var(--ink-text)" }) }}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <FormSection title={TARGETS.aroma} hint="by smell">
          <Scale name="Fragrance" value={intensity.fragrance} onPick={rate("fragrance")} />
          <Scale name="Aroma" value={intensity.aroma} onPick={rate("aroma")} />
          <TastingNotesPicker {...noteProps("aroma")} />
        </FormSection>

        <FormSection title={TARGETS.flavour} hint="in the mouth">
          <Scale name="Flavor" value={intensity.flavour} onPick={rate("flavour")} />
          <Scale name="Aftertaste" value={intensity.aftertaste} onPick={rate("aftertaste")} />
          <TastingNotesPicker {...noteProps("flavour")}>
            <Picks legend="Main tastes" options={TASTES} picked={mainTastes} onToggle={(v) => setMainTastes((l) => toggleUpToTwo(l, v))} />
          </TastingNotesPicker>
        </FormSection>

        <FormSection title="Acidity" hint="sour taste">
          <Scale name="Acidity" label="Intensity" value={acidity} onPick={setAcidity} />
          <Words name="Acidity" value={acidityWords} onChange={setAcidityWords} />
        </FormSection>

        <FormSection title="Sweetness" hint="sweet taste and aroma">
          <Scale name="Sweetness" label="Intensity" value={sweetness} onPick={setSweetness} />
          <Words name="Sweetness" value={sweetnessWords} onChange={setSweetnessWords} />
        </FormSection>

        <FormSection title="Mouthfeel" hint="texture in the mouth">
          <Scale name="Mouthfeel" label="Intensity" value={intensity.mouthfeel} onPick={rate("mouthfeel")} />
          <Picks legend="Feels" options={FEELS} picked={mouthfeel} onToggle={(v) => setMouthfeel((l) => toggleUpToTwo(l, v))} />
        </FormSection>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 16 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 16, fontWeight: 500 }}>Overall impression</span>
            <textarea className="in" value={overall} onChange={(event) => setOverall(event.target.value)} style={{ height: 110, padding: 12, resize: "vertical", lineHeight: 1.5 }} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 16, fontWeight: 500 }}>Next roast notes / changes</span>
            <textarea className="in" value={nextRoast} onChange={(event) => setNextRoast(event.target.value)} style={{ height: 110, padding: 12, resize: "vertical", lineHeight: 1.5 }} />
          </label>
        </div>
      </section>
    </>
  );
}

/** Each section keeps its own search and selected family as you move through the form. */
function TastingNotesPicker({ section, notes, onAdd, onRemove, children }: {
  section: string;
  notes: readonly TastingNote[];
  onAdd: (note: TastingNote) => void;
  onRemove: (word: string) => void;
  children?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [openFamily, setOpenFamily] = useState(FLAVOUR_WHEEL[0]!);
  const counts = familyCounts(notes);
  const matches = wheelMatches(query);
  const add = (note: TastingNote) => {
    onAdd(note);
    setQuery("");
  };

  const noteBox = (
    <div style={{ border: "1.5px solid var(--line)", background: "var(--card)", padding: 14, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
        <span style={{ fontSize: 15, fontWeight: 600 }}>Tasting notes</span>
        <span className="lbl">{notes.length} of {NOTE_LIMIT}</span>
      </div>
      <input
        aria-label={`Add a ${section.toLowerCase()} note`}
        placeholder="Add a note, e.g. apple"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && query.trim() !== "") {
            event.preventDefault();
            add({ word: query, family: null, group: null });
          }
        }}
        style={underlineInput}
      />
      {query.trim().length >= 2 ? (
        <div role="listbox" aria-label="Matches from the flavor wheel" style={{ border: "1px solid var(--line)", background: "var(--card)", display: "flex", flexDirection: "column", marginTop: -6 }}>
          {matches.map((match) => (
            <button key={`${match.group}-${match.word}`} type="button" role="option" aria-selected="false"
              onClick={() => add({ word: match.word, family: match.family, group: match.group })}
              style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", minHeight: 44, padding: "0 14px", border: 0, borderBottom: "1px solid var(--line-soft)", background: "transparent", fontFamily: "inherit", fontSize: 15, color: "var(--ink)", cursor: "pointer", textAlign: "left" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: "50%", background: match.color }} />{match.word}
              </span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{pathOf(match.family, match.group)}</span>
            </button>
          ))}
          <button type="button" onClick={() => add({ word: query, family: null, group: null })}
            style={{ minHeight: 44, padding: "0 14px", border: 0, background: "transparent", fontFamily: "inherit", fontSize: 14, color: "var(--muted)", cursor: "pointer", textAlign: "left" }}>
            Add “{query.trim()}” as your own word
          </button>
        </div>
      ) : null}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, minHeight: 36 }}>
        {notes.map((note) => {
          const colour = colourOf(note) ?? "#5E5C55";
          const ink = textOn(colour);
          return (
            <span key={note.word} style={{ display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 6px 0 14px", borderRadius: 999, background: colour, color: ink, fontSize: 14 }}>
              {note.word} <span style={{ fontSize: 12, opacity: 0.8 }}>{note.family === null ? "Custom note" : pathOf(note.family, note.group)}</span>
              <button type="button" aria-label={`Remove ${note.word}`} onClick={() => onRemove(note.word)}
                style={{ width: 28, height: 28, border: 0, borderRadius: "50%", background: "transparent", color: ink, cursor: "pointer" }}>×</button>
            </span>
          );
        })}
      </div>
      {notes.length >= NOTE_LIMIT ? <p style={{ ...errorStyle, fontSize: 13 }}>5 notes is the SCA limit. Remove one to add another.</p> : null}
    </div>
  );

  return (
    <>
      {children ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" }}>
          <div style={{ flex: "3 1 420px", minWidth: 0 }}>{noteBox}</div>
          <div style={{ flex: "1 1 220px", minWidth: 0 }}>{children}</div>
        </div>
      ) : noteBox}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 28, alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 440px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
            <span style={{ fontSize: 14, fontWeight: 500 }}>Browse the tasting-note wheel</span>
            <div role="tablist" aria-label="Flavor families" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {FLAVOUR_WHEEL.map((family) => {
                const on = family.name === openFamily.name;
                return (
                  <button key={family.name} type="button" role="tab" aria-selected={on} onClick={() => setOpenFamily(family)}
                    style={{ height: 34, padding: "0 12px", borderRadius: 999, fontSize: 13, cursor: "pointer", fontFamily: "inherit", border: "1px solid var(--ink)", background: on ? "var(--ink)" : "transparent", color: on ? "var(--paper)" : "var(--ink)", display: "inline-flex", alignItems: "center", gap: 7 }}>
                    <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: family.color }} />
                    {family.name}{counts[family.name] ? ` · ${counts[family.name]}` : ""}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "4px 0" }}>
              {openFamily.groups.map((group) => (
                <div key={group.name} style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "6px 14px" }}>
                  <span className="lbl" style={{ minWidth: 130, display: "inline-flex", alignItems: "center", gap: 7 }}>
                    <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: "50%", background: group.color }} />{group.name}
                  </span>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, flex: 1 }}>
                    {group.words.map((word) => {
                      const selected = notes.find((note) => note.word.toLowerCase() === word.name.toLowerCase());
                      return (
                        <button key={word.name} type="button" aria-pressed={selected !== undefined}
                          onClick={() => selected ? onRemove(selected.word) : add({ word: word.name, family: openFamily.name, group: group.name })}
                          style={{ height: 32, padding: "0 11px", borderRadius: 999, border: `1px solid ${selected ? word.color : "var(--line)"}`, background: selected ? word.color : "var(--card)", fontFamily: "inherit", fontSize: 13, color: selected ? textOn(word.color) : "var(--ink)", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 7 }}>
                          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: word.color, boxShadow: "0 0 0 1px rgba(22,21,18,.12)" }} />
                          {word.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, width: "min(260px, 100%)" }}>
          <svg viewBox="0 0 280 280" role="img" aria-label={`${section} tasting-note wheel`} style={{ width: "min(260px, 100%)", height: "auto", fontFamily: "Geist,sans-serif" }}>
            {wheelSegments().map(({ family, d, labelX, labelY }) => {
              const on = Boolean(counts[family.name]);
              return (
                <g key={family.name}>
                  <path d={d} fill={on ? family.color : faded(family.color)} stroke="#ECECE7" strokeWidth="3" />
                  <text x={labelX.toFixed(1)} y={labelY.toFixed(1)} textAnchor="middle" fontSize="10.5" fontWeight={on ? 600 : 400} fill={on ? textOn(family.color) : "#161512"}>
                    {wheelLabel(family.name)}
                  </text>
                </g>
              );
            })}
            <circle cx="140" cy="140" r="52" fill="#ECECE7" />
            <text x="140" y="138" textAnchor="middle" fontSize="26" fontWeight="500" fill="#161512">{notes.length}</text>
            <text x="140" y="156" textAnchor="middle" fontSize="10" fill="#5E5C55">NOTES</text>
          </svg>
          <span className="lbl">Flavor families · SCA wheel</span>
        </div>
      </div>
    </>
  );
}

function AttributeRow({ name, value, missing, onPick }: { name: string; value: number | null; missing: boolean; onPick: (n: number) => void }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 16px", padding: "10px 0", borderTop: "1px solid var(--line-soft)" }}>
      <span style={{ width: 120, fontSize: 16, fontWeight: 500, ...(missing ? { color: "var(--error)" } : {}) }}>{name}</span>
      <div role="radiogroup" aria-label={name} aria-invalid={missing || undefined} style={{ display: "flex", gap: 4, flex: "1 1 260px", minWidth: 0 }}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
          const on = value === n;
          return (
            <button key={n} type="button" role="radio" aria-checked={on} onClick={() => onPick(n)}
              style={{ flex: 1, height: 44, minWidth: 0, border: 0, borderRadius: 2, fontSize: 15, fontWeight: 500, cursor: "pointer", fontFamily: "inherit",
                background: on ? "var(--ink-text)" : value !== null && n < value ? "var(--lime-soft)" : "var(--paper)", color: on ? "var(--paper)" : "var(--ink-text)" }}>
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Your own words for a section with no list to pick from (SCA-103 6.3.4). */
function Words({ name, value, onChange }: { name: string; value: string; onChange: (text: string) => void }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ flex: "0 0 84px", fontSize: 14, fontWeight: 500 }}>Words<span className="vh"> for {name.toLowerCase()}</span></span>
      <input placeholder="Your words" value={value} onChange={(event) => onChange(event.target.value)} style={{ ...underlineInput, height: 32, flex: 1 }} />
    </label>
  );
}

/** One section of the descriptive form: its name, then its scales and picks. */
function FormSection({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section aria-label={title} style={{ display: "flex", flexDirection: "column", gap: 12, borderTop: "1px solid var(--ink-text)", paddingTop: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{title} <span style={{ fontSize: 13, fontWeight: 400, color: "var(--muted)" }}>· {hint}</span></h3>
        <span className="lbl">Intensity 0 to 15 · tap or drag</span>
      </div>
      {children}
    </section>
  );
}

/** One section's total intensity, 0 to 15 (SCA-103 6.2). Supports tap/click and pointer drag on mouse and touch. */
function Scale({ name, label = name, value, onPick }: { name: string; label?: string; value: number | null; onPick: (n: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const pointerHandledRef = useRef(false);
  const lastPickedRef = useRef<number | null>(value);
  lastPickedRef.current = value;
  const [dragging, setDragging] = useState(false);

  const pickAt = (clientX: number) => {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const next = Math.max(0, Math.min(15, Math.floor(((clientX - rect.left) / rect.width) * 16)));
    if (next !== lastPickedRef.current) {
      lastPickedRef.current = next;
      onPick(next);
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    event.preventDefault();
    draggingRef.current = true;
    pointerHandledRef.current = true;
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pickAt(event.clientX);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    pickAt(event.clientX);
  };

  const stopDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setTimeout(() => { pointerHandledRef.current = false; }, 0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = value ?? 0;
    const moves: Record<string, number> = {
      Home: 0, End: 15,
      ArrowRight: Math.min(15, value === null ? 0 : current + 1),
      ArrowUp: Math.min(15, value === null ? 0 : current + 1),
      ArrowLeft: Math.max(0, current - 1),
      ArrowDown: Math.max(0, current - 1),
    };
    const next = moves[event.key];
    if (typeof next === "number") {
      event.preventDefault();
      onPick(next);
    }
  };

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ flex: "0 0 84px", fontSize: 14, fontWeight: 500 }}>{label}</span>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <div
          ref={track}
          role="radiogroup"
          aria-label={`${name} intensity`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={stopDrag}
          onPointerCancel={stopDrag}
          onKeyDown={onKeyDown}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(16,minmax(0,1fr))",
            height: 36,
            borderLeft: "1.5px solid var(--ink)",
            borderBottom: "1.5px solid var(--ink)",
            touchAction: "none",
            userSelect: "none",
            WebkitUserSelect: "none",
            cursor: dragging ? "grabbing" : "pointer",
          }}
        >
          {Array.from({ length: 16 }, (_, n) => {
            const filled = value !== null && n <= value;
            const notch = n % 5 === 4 ? "var(--ink)" : filled ? "rgba(22, 21, 18, 0.38)" : "var(--line)";
            return (
              <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${name} ${n}`}
                onClick={() => {
                  if (pointerHandledRef.current) {
                    pointerHandledRef.current = false;
                    return;
                  }
                  onPick(n);
                }}
                style={{ border: 0, borderRight: `1px solid ${notch}`, cursor: dragging ? "grabbing" : "pointer", padding: 0,
                  background: !filled ? "transparent" : n === value ? "var(--green)" : "var(--green-light)" }} />
            );
          })}
        </div>
        <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "repeat(16,minmax(0,1fr))", fontFamily: "'Geist Mono',monospace", fontSize: 10, color: "var(--muted)" }}>
          {Array.from({ length: 16 }, (_, n) => <span key={n}>{n % 5 === 0 ? n : ""}</span>)}
        </div>
      </div>
      <span style={{ flex: "0 0 28px", fontSize: 20, fontWeight: 500, textAlign: "right", paddingBottom: 12 }}>{value ?? BLANK}</span>
    </div>
  );
}

function Picks<T extends string>({ legend, options, picked, onToggle, scale }: {
  legend: string; options: readonly (readonly [T, string])[]; picked: readonly T[]; onToggle: (value: T) => void; scale?: ReactNode;
}): ReactNode {
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
      <legend style={{ padding: 0, fontSize: 16, fontWeight: 500, float: "left", width: "100%" }}>
        {legend} <span style={{ fontSize: 13, fontWeight: 400, color: "var(--muted)" }}>· up to 2</span>
      </legend>
      {scale}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {options.map(([value, label]) => (
          <button key={value} type="button" className="chip" aria-pressed={picked.includes(value)} onClick={() => onToggle(value)}
            style={picked.includes(value) ? pickedChip : undefined}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
