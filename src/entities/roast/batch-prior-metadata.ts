import type { ChargeTarget } from "./machine";
import type { Range, StepTrigger } from "./step-trigger";

export const M10_BATCH_PRIOR_REASON_IDS = [
  "M10_V1_CHARGE_BY_NOMINAL_LOAD",
  "M10_V1_HEATER_BY_NOMINAL_LOAD",
  "M10_V1_SOAK_BY_NOMINAL_LOAD",
  "M10_V1_TP_BY_NOMINAL_LOAD",
  "M10_V1_PHASES_BY_NOMINAL_LOAD",
  "M10_V1_EARLY_ENERGY_ONE_INCREMENT",
  "M10_V1_RETAIN_AUTHORED_TRIGGERS",
  "M10_V1_RETAIN_AUTHORED_AIRFLOW",
  "M10_V1_RETAIN_AUTHORED_DRUM",
  "M10_V1_RETAIN_PROBE_EVENT_EXPECTATIONS",
] as const;
export type M10BatchPriorReasonId = (typeof M10_BATCH_PRIOR_REASON_IDS)[number];

export type BatchPriorAuthoredTarget =
  | {
      kind: "CHARGE_TARGET";
      bias: "GENTLER" | "STANDARD" | "STRONGER";
      value: ChargeTarget;
    }
  | {
      kind: "PROFILE_RANGE";
      field: "dryingSeconds" | "maillardSeconds";
      value: Range;
    }
  | {
      kind: "PROFILE_SCALAR";
      field: "turningPointSeconds" | "turningPointTempC" | "dryEndTempC" | "firstCrackTempC";
      value: number;
    }
  | { kind: "BASE_SETPOINT"; stepId: string; channelId: string; value: number | null }
  | {
      kind: "EARLY_ENERGY_SETPOINT";
      bias: "GENTLER" | "STANDARD" | "STRONGER";
      stepId: string;
      channelId: string;
      value: number | null;
    }
  | { kind: "BASE_TRIGGER"; stepId: string; value: StepTrigger }
  | {
      kind: "EARLY_ENERGY_TRIGGER";
      bias: "GENTLER" | "STANDARD" | "STRONGER";
      stepId: string;
      value: StepTrigger;
    };

export interface BatchPriorAuthoredReason {
  reasonId: M10BatchPriorReasonId;
  reason: string;
  source: "STARTING_GUESS";
  targets: readonly BatchPriorAuthoredTarget[];
  inputFields: readonly ["machine", "nominalBatchSizeG"];
}

export interface BatchPriorModelRef {
  id: string;
  version: string;
}

export interface BatchPriorMaterialization {
  model: BatchPriorModelRef;
  machineId: string;
  machineBatchProfileId: string;
  profileRevisionAtMaterialization: number;
  nominalBatchSizeG: number;
  materializedAt: string;
  reasons: readonly BatchPriorAuthoredReason[];
}

export interface BatchPriorAdoptionRecord {
  from: BatchPriorModelRef;
  to: BatchPriorModelRef;
  nominalBatchSizeG: number;
  adoptedAt: string;
  kind: "FULL_REPLACEMENT";
}

/** Durable metadata only, kept independent of the profile's numeric state. */
export interface BatchPriorProfileState {
  materialization: BatchPriorMaterialization;
  adoptionHistory: readonly BatchPriorAdoptionRecord[];
}
