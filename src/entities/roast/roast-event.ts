import type { RoastStatusValue } from "./status";
import type {
  CorrectRoastEventRequest,
  EventCaptureSource,
  RecordRoastEventRequest,
  RoastEvent,
  RoastMilestone,
} from "../../shared/api/contracts";

/** The durable aggregate loaded and saved as one consistency boundary. */
export interface RoastEventAggregate {
  roastId: string;
  status: RoastStatusValue;
  events: RoastEvent[];
}

export interface RoastEventRepository {
  load(roastId: string): RoastEventAggregate | null;
  save(aggregate: RoastEventAggregate): void;
  nextEventId(): string;
}

export type RoastEventRefusalCode = "NOT_FOUND" | "INVALID_ACTION";

export class RoastEventRefusal extends Error {
  readonly code: RoastEventRefusalCode;

  constructor(code: RoastEventRefusalCode, message: string) {
    super(message);
    this.name = "RoastEventRefusal";
    this.code = code;
  }
}

const TERMINAL_MILESTONES = new Set<RoastMilestone>(["DROP", "ABORT"]);

const sourceRank: Record<EventCaptureSource, number> = {
  LEGACY_UNVERIFIED: 0,
  IMPORTED_ARTIFACT: 1,
  CAPTURED_LIVE: 2,
  ENTERED_AFTERWARD: 3,
};

/**
 * The current projection of a semantic milestone.
 *
 * All observations remain in the event log. The latest recorded observation
 * wins the compatibility projection, with source rank and id as stable ties.
 * This is intentionally a projection rather than a uniqueness constraint.
 */
export const canonicalEventFor = (
  events: readonly RoastEvent[],
  milestone: RoastMilestone,
): RoastEvent | null =>
  events
    .filter((event) => event.milestone === milestone && !event.retractedAt)
    .toSorted((a, b) => {
      const aWritten = a.correctedAt ?? a.recordedAt;
      const bWritten = b.correctedAt ?? b.recordedAt;
      return (
        sourceRank[b.captureSource] - sourceRank[a.captureSource] ||
        bWritten.localeCompare(aWritten) ||
        b.id.localeCompare(a.id)
      );
    })[0] ?? null;

/** Legacy GraphQL timing is a read-only projection of canonical events. */
export const legacyTimingFromEvents = (
  events: readonly RoastEvent[],
): { firstCrackSeconds: number | null; dropSeconds: number | null } => ({
  firstCrackSeconds:
    canonicalEventFor(events, "FIRST_CRACK_START")?.atSeconds ?? null,
  dropSeconds: canonicalEventFor(events, "DROP")?.atSeconds ?? null,
});

/**
 * Server-owned seconds from CHARGE.
 *
 * CHARGE is exactly zero by definition. ABORT may precede CHARGE and therefore
 * remain null. No other missing charge is converted to a plausible-looking 0.
 */
export const atSecondsFromCharge = (
  milestone: RoastMilestone,
  occurredAt: string,
  charge: RoastEvent | null,
): number | null => {
  if (milestone === "CHARGE") return 0;
  if (!charge || charge.occurredAt === null) return null;
  const delta =
    (Date.parse(occurredAt) - Date.parse(charge.occurredAt)) / 1000;
  return Number.isFinite(delta) ? Math.floor(delta) : null;
};

const requireAggregate = (
  repository: RoastEventRepository,
  roastId: string,
): RoastEventAggregate => {
  const aggregate = repository.load(roastId);
  if (!aggregate)
    throw new RoastEventRefusal("NOT_FOUND", `No roast ${roastId}.`);
  return aggregate;
};

const currentCharge = (events: readonly RoastEvent[]): RoastEvent | null =>
  canonicalEventFor(events, "CHARGE");

const assertValidOccurredAt = (occurredAt: string): void => {
  if (!Number.isFinite(Date.parse(occurredAt)))
    throw new RoastEventRefusal(
      "INVALID_ACTION",
      "occurredAt must be a valid timestamp.",
    );
};

const statusAfter = (
  status: RoastStatusValue,
  milestone: RoastMilestone,
): RoastStatusValue => {
  if (milestone === "ABORT") return "ABORTED";
  if (milestone === "DROP" && status === "DRAFT") return "RESTING";
  return status;
};

export interface RoastEventServiceOptions {
  now?: () => string;
}

/** Domain/REST application service. Persistence adapters contain no policy. */
export const createRoastEventService = (
  repository: RoastEventRepository,
  options: RoastEventServiceOptions = {},
) => {
  const now = options.now ?? (() => new Date().toISOString());

  const list = (roastId: string): RoastEvent[] =>
    requireAggregate(repository, roastId).events
      .filter((event) => !event.retractedAt)
      .toSorted(
        (a, b) =>
          (a.atSeconds ?? Number.MAX_SAFE_INTEGER) -
            (b.atSeconds ?? Number.MAX_SAFE_INTEGER) ||
          (a.occurredAt ?? "").localeCompare(b.occurredAt ?? "") ||
          a.id.localeCompare(b.id),
      )
      .map((event) => structuredClone(event));

  const record = (
    roastId: string,
    input: RecordRoastEventRequest,
  ): RoastEvent => {
    assertValidOccurredAt(input.occurredAt);
    const aggregate = requireAggregate(repository, roastId);

    if (
      input.captureSource === "CAPTURED_LIVE" &&
      aggregate.events.some(
        (event) =>
          event.captureSource !== "LEGACY_UNVERIFIED" &&
          !event.retractedAt &&
          TERMINAL_MILESTONES.has(event.milestone),
      )
    )
      throw new RoastEventRefusal(
        "INVALID_ACTION",
        "This roast is already terminal.",
      );

    // Active capture is a singleton per semantic milestone. Other source
    // observations remain retainable; the database mirrors this as a partial
    // unique index rather than UNIQUE(roast_id, milestone).
    if (
      input.captureSource === "CAPTURED_LIVE" &&
      aggregate.events.some(
        (event) =>
          event.milestone === input.milestone &&
          event.initialCaptureSource === "CAPTURED_LIVE",
      )
    )
      throw new RoastEventRefusal(
        "INVALID_ACTION",
        `This roast already has a live ${input.milestone} observation.`,
      );

    const charge = currentCharge(aggregate.events);
    if (
      input.milestone !== "CHARGE" &&
      input.milestone !== "ABORT" &&
      !charge
    )
      throw new RoastEventRefusal(
        "INVALID_ACTION",
        "This roast has not been charged, so there is nothing to measure from.",
      );

    const atSeconds = atSecondsFromCharge(
      input.milestone,
      input.occurredAt,
      charge,
    );
    if (input.milestone !== "CHARGE" && charge && (atSeconds ?? -1) < 0)
      throw new RoastEventRefusal(
        "INVALID_ACTION",
        "A post-charge milestone cannot occur before CHARGE.",
      );

    const writtenAt = now();
    const saved: RoastEvent = {
      id: repository.nextEventId(),
      roastId,
      milestone: input.milestone,
      atSeconds,
      occurredAt: input.occurredAt,
      recordedAt: writtenAt,
      captureSource: input.captureSource,
      initialCaptureSource: input.captureSource,
      correctedAt: null,
      observations: input.observations ?? [],
      abortReason: input.abortReason ?? null,
      note: input.note ?? null,
    };

    const withSaved = [...aggregate.events, saved];
    const savedCharge = currentCharge(withSaved);
    const reflowed = withSaved.map((event) =>
      event.captureSource === "LEGACY_UNVERIFIED"
        ? event
        : {
            ...event,
            atSeconds: atSecondsFromCharge(
              event.milestone,
              event.occurredAt,
              savedCharge,
            ),
          },
    );
    repository.save({
      ...aggregate,
      status: statusAfter(aggregate.status, input.milestone),
      events: reflowed,
    });
    return structuredClone(reflowed.find((event) => event.id === saved.id)!);
  };

  const correct = (
    roastId: string,
    eventId: string,
    input: CorrectRoastEventRequest,
  ): RoastEvent => {
    const aggregate = requireAggregate(repository, roastId);
    const existing = aggregate.events.find((event) => event.id === eventId);
    if (!existing)
      throw new RoastEventRefusal(
        "NOT_FOUND",
        `No event ${eventId} on roast ${roastId}.`,
      );
    if (existing.captureSource === "LEGACY_UNVERIFIED")
      throw new RoastEventRefusal(
        "INVALID_ACTION",
        "Legacy offset history is immutable; add a factual retrospective observation instead.",
      );

    const occurredAt = input.occurredAt ?? existing.occurredAt;
    assertValidOccurredAt(occurredAt);
    const changedTime = occurredAt !== existing.occurredAt;
    const correctionTime = now();
    const corrected: RoastEvent = {
      ...existing,
      occurredAt,
      captureSource: changedTime ? "ENTERED_AFTERWARD" : existing.captureSource,
      correctedAt: correctionTime,
      observations: input.observations ?? existing.observations,
      abortReason:
        input.abortReason === undefined ? existing.abortReason : input.abortReason,
      note: input.note === undefined ? existing.note : input.note,
    };

    const replaced = aggregate.events.map((event) =>
      event.id === eventId ? corrected : event,
    );
    const charge = currentCharge(replaced);
    const reflowed = replaced.map((event) => {
      if (event.captureSource === "LEGACY_UNVERIFIED") return event;
      const atSeconds = atSecondsFromCharge(event.milestone, event.occurredAt, charge);
      if (event.milestone !== "CHARGE" && charge && (atSeconds ?? -1) < 0)
        throw new RoastEventRefusal(
          "INVALID_ACTION",
          "A post-charge milestone cannot occur before CHARGE.",
        );
      return { ...event, atSeconds };
    });
    const saved = reflowed.find((event) => event.id === eventId)!;
    repository.save({ ...aggregate, events: reflowed });
    return structuredClone(saved);
  };

  const retract = (roastId: string, eventId: string): void => {
    const aggregate = requireAggregate(repository, roastId);
    const existing = aggregate.events.find((event) => event.id === eventId);
    if (!existing)
      throw new RoastEventRefusal("NOT_FOUND", `No event ${eventId} on roast ${roastId}.`);
    if (existing.retractedAt) return;
    repository.save({
      ...aggregate,
      events: aggregate.events.map((event) =>
        event.id === eventId ? { ...event, retractedAt: now() } : event,
      ),
    });
  };

  return { list, record, correct, retract };
};

export interface LegacyRoastTiming {
  firstCrackSeconds: number | null;
  dropSeconds: number | null;
}

export class LegacyTimingMigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LegacyTimingMigrationError";
  }
}

/**
 * Internal representation migration. This is deliberately not part of the
 * public event service: ordinary callers cannot claim LEGACY_UNVERIFIED or
 * provide an authoritative offset.
 */
export const migrateLegacyRoastTiming = (
  repository: RoastEventRepository,
  roastId: string,
  timing: LegacyRoastTiming,
  recordedAt: string,
): readonly RoastEvent[] => {
  const aggregate = requireAggregate(repository, roastId);
  const values = [timing.firstCrackSeconds, timing.dropSeconds].filter(
    (value): value is number => value !== null,
  );
  if (values.some((value) => !Number.isInteger(value) || value < 0))
    throw new LegacyTimingMigrationError(
      `Legacy timing for ${roastId} must contain non-negative integer offsets.`,
    );
  if (
    timing.firstCrackSeconds !== null &&
    timing.dropSeconds !== null &&
    timing.dropSeconds < timing.firstCrackSeconds
  )
    throw new LegacyTimingMigrationError(
      `Legacy DROP precedes sustained first crack for ${roastId}.`,
    );

  const candidates = [
    ["FIRST_CRACK_START", timing.firstCrackSeconds],
    ["DROP", timing.dropSeconds],
  ] as const;
  const created: RoastEvent[] = [];
  for (const [milestone, atSeconds] of candidates) {
    if (atSeconds === null) continue;
    const existing = aggregate.events.filter((event) => event.milestone === milestone);
    if (existing.some((event) => event.captureSource !== "LEGACY_UNVERIFIED")) continue;
    if (existing.some((event) => event.captureSource === "LEGACY_UNVERIFIED")) continue;
    created.push({
      id: repository.nextEventId(),
      roastId,
      milestone,
      atSeconds,
      occurredAt: null,
      recordedAt,
      captureSource: "LEGACY_UNVERIFIED",
      initialCaptureSource: "LEGACY_UNVERIFIED",
      correctedAt: null,
      retractedAt: null,
      observations: [],
      abortReason: null,
      note: null,
    });
  }
  if (created.length > 0)
    repository.save({ ...aggregate, events: [...aggregate.events, ...created] });
  return created.map((event) => structuredClone(event));
};
