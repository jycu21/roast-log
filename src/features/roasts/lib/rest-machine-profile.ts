import type {
  Machine as ApiMachine,
  MachineBatchProfile as ApiMachineBatchProfile,
  MachineBatchProfileSummary as ApiMachineBatchProfileSummary,
} from "../../../shared/api/contracts";
import type {
  MachineBatchProfile,
  ProfileControlStep,
  SequencePatch,
} from "../../../entities/roast/batch-profile";
import type { Machine } from "../../../entities/roast/machine";
import type { StepTrigger } from "../../../entities/roast/step-trigger";
import type { ProfileOption } from "./machine-selection";

export type ReadMachine = Machine & { id: string };

/**
 * Explicit transport-to-domain mapping.
 *
 * Zod owns the runtime wire contract; the roasting entities remain independent
 * of it. Keeping this mapping visible prevents a generated REST type from
 * quietly becoming the domain model just because their current fields align.
 */
export const machineFromApi = (machine: ApiMachine): ReadMachine => ({
  id: machine.id,
  name: machine.name,
  manufacturer: machine.manufacturer,
  model: machine.model,
  nominalCapacityMinG: machine.nominalCapacityMinG,
  nominalCapacityMaxG: machine.nominalCapacityMaxG,
  heatingTraits: machine.heatingTraits.map((trait) => ({
    type: trait.type,
    ...(trait.label === undefined ? {} : { label: trait.label }),
  })),
  controlChannels: machine.controlChannels.map((channel) => ({
    id: channel.id,
    role: channel.role,
    label: channel.label,
    unit: channel.unit,
    ...(channel.unitLabel === undefined ? {} : { unitLabel: channel.unitLabel }),
    min: channel.min,
    max: channel.max,
    increment: channel.increment,
    ordinal: channel.ordinal,
  })),
  sensors: machine.sensors.map((sensor) => ({
    id: sensor.id,
    label: sensor.label,
    kind: sensor.kind,
    unit: sensor.unit,
    ...(sensor.unitLabel === undefined ? {} : { unitLabel: sensor.unitLabel }),
  })),
  firstRoastHeuristicId: machine.firstRoastHeuristicId,
  legacyTypeText: machine.legacyTypeText,
  active: machine.active,
});

export const profileOptionFromApi = (
  profile: ApiMachineBatchProfileSummary,
): ProfileOption => ({
  id: profile.id,
  machineId: profile.machineId,
  nominalBatchSizeG: profile.nominalBatchSizeG,
  firstRoastHeuristicId: profile.firstRoastHeuristicId,
});

const triggerFromApi = (
  trigger: ApiMachineBatchProfile["baseSequence"][number]["trigger"],
): StepTrigger => {
  switch (trigger.kind) {
    case "TIME":
      return { kind: trigger.kind, atSeconds: { ...trigger.atSeconds } };
    case "TIME_WINDOW":
      return {
        kind: trigger.kind,
        seconds: {
          source: trigger.seconds.source,
          value: trigger.seconds.value ? { ...trigger.seconds.value } : null,
        },
      };
    case "SENSOR_VALUE":
      return {
        kind: trigger.kind,
        sensorId: trigger.sensorId,
        unit: trigger.unit,
        value: { ...trigger.value },
      };
    case "SENSOR_WINDOW":
      return {
        kind: trigger.kind,
        sensorId: trigger.sensorId,
        unit: trigger.unit,
        range: {
          source: trigger.range.source,
          value: trigger.range.value ? { ...trigger.range.value } : null,
        },
      };
    case "ROAST_EVENT":
      return {
        kind: trigger.kind,
        event: trigger.event,
        ...(trigger.afterSeconds === undefined
          ? {}
          : { afterSeconds: { ...trigger.afterSeconds } }),
      };
    case "PHASE_FRACTION":
      return {
        kind: trigger.kind,
        phase: trigger.phase,
        fraction: { ...trigger.fraction },
      };
    case "MANUAL_CUE":
      return { kind: trigger.kind, label: trigger.label };
  }
};

const stepFromApi = (
  step: ApiMachineBatchProfile["baseSequence"][number],
): ProfileControlStep => ({
  stepId: step.stepId,
  stage: step.stage,
  trigger: triggerFromApi(step.trigger),
  setpoints: step.setpoints.map((setpoint) => ({
    channelId: setpoint.channelId,
    value: { ...setpoint.value },
  })),
});

const patchFromApi = (
  patch: ApiMachineBatchProfile["earlyEnergy"]["STANDARD"],
): SequencePatch => ({
  setpointOverrides: patch.setpointOverrides.map((override) => ({
    stepId: override.stepId,
    channelId: override.channelId,
    value: { ...override.value },
  })),
  triggerOverrides: patch.triggerOverrides.map((override) => ({
    stepId: override.stepId,
    trigger: triggerFromApi(override.trigger),
  })),
});

const range = (
  value: ApiMachineBatchProfile["dryingSeconds"],
): MachineBatchProfile["dryingSeconds"] => ({
  source: value.source,
  value: value.value ? { ...value.value } : null,
});

const scalar = (
  value: ApiMachineBatchProfile["dryEndTempC"],
): MachineBatchProfile["dryEndTempC"] => ({ ...value });

export const profileFromApi = (
  profile: ApiMachineBatchProfile,
): MachineBatchProfile => ({
  id: profile.id,
  machineId: profile.machineId,
  nominalBatchSizeG: profile.nominalBatchSizeG,
  revision: profile.revision,
  batchPrior: profile.batchPrior ? structuredClone(profile.batchPrior) : null,
  firstRoastHeuristicId: profile.firstRoastHeuristicId,
  charge: {
    GENTLER: {
      source: profile.charge.GENTLER.source,
      value: profile.charge.GENTLER.value
        ? { ...profile.charge.GENTLER.value }
        : null,
    },
    STANDARD: {
      source: profile.charge.STANDARD.source,
      value: profile.charge.STANDARD.value
        ? { ...profile.charge.STANDARD.value }
        : null,
    },
    STRONGER: {
      source: profile.charge.STRONGER.source,
      value: profile.charge.STRONGER.value
        ? { ...profile.charge.STRONGER.value }
        : null,
    },
  },
  baseSequence: profile.baseSequence.map(stepFromApi),
  earlyEnergy: {
    GENTLER: patchFromApi(profile.earlyEnergy.GENTLER),
    STANDARD: patchFromApi(profile.earlyEnergy.STANDARD),
    STRONGER: patchFromApi(profile.earlyEnergy.STRONGER),
  },
  dryingSeconds: range(profile.dryingSeconds),
  maillardSeconds: range(profile.maillardSeconds),
  developmentSeconds: range(profile.developmentSeconds),
  deltaBtC: range(profile.deltaBtC),
  turningPointSeconds: scalar(profile.turningPointSeconds),
  turningPointTempC: scalar(profile.turningPointTempC),
  dryEndTempC: scalar(profile.dryEndTempC),
  firstCrackTempC: scalar(profile.firstCrackTempC),
});
