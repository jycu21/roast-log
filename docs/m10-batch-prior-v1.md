# `m10-batch-prior-v1` numeric template proposal

**Status:** proposed for review; not implemented and not a machine default
**Model ID:** `m10-batch-prior-v1`
**Applies to:** an uninitialised configured Kaleido M10 profile at exactly 500,
600, 700, 800, 900 or 1000 g

This document proposes the first numeric templates for the batch-prior contract
defined in `docs/machine-model.md`. Every generated numeric leaf is
`STARTING_GUESS`. Nothing here is measured, calibrated or promoted to
`MACHINE_DEFAULT`.

## 1. Evidence and limits

The manufacturer's current public M10-family page describes carbon-fibre
infrared/direct-fire plus hot-air heating, a 300–1000 g normal capacity, 1200 g
maximum. The page mixes M10 and M10S naming, so it is useful only as a broad
machine-family constraint. It does not publish batch-size recipes:

- https://kaleido-sniper.com/products/kaleido-sniper-m10-dual-system-electric-heating-professional-coffee-roasterkaleido-system-artisancontrol-direct-fire-heating-500-1200g

Experimental and modelled work on a different, spouted-bed roaster found that
larger batches heated more slowly under otherwise constant conditions. That is
directional support for treating batch size as relevant, but it is not evidence
for any M10 number below:

- https://doi.org/10.3390/beverages11060162

Therefore v1 is deliberately conservative:

1. It is a closed lookup table, not an interpolation or scaling formula.
2. The existing 800 g authored fixture is the centre anchor.
3. Charge, early heater delivery and timing expectations change modestly with
   nominal load.
4. Airflow, drum speed, dry-end temperature, first-crack temperature, ΔBT and
   development intent do not change without M10-specific evidence.
5. No value is inferred from roast history on another profile.

The monotonic shape is an authored hypothesis: more nominal bean mass receives
a higher charge target, more sustained heater input and slightly later expected
phase windows. It must not be described as a physical law.

## 2. Closed profile lookup

Only an exact configured `nominalBatchSizeG` match is valid. An unsupported size
returns no batch prior. It must not select a nearest row or interpolate between
rows.

All charge temperatures name the configured `beadProbe` in °C.

| Profile | Charge G / S / R | TP expectation | Drying | Maillard | Derived FC window | Development | Derived OMNI drop window |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 500 g | 203 / 205 / 207 | 0:45 · 100 °C | 4:45–5:05 | 2:55–3:15 | 7:40–8:20 | 1:15–1:30 | 8:55–9:50 |
| 600 g | 205 / 207 / 209 | 0:50 · 98 °C | 4:55–5:15 | 3:00–3:20 | 7:55–8:35 | 1:15–1:30 | 9:10–10:05 |
| 700 g | 207 / 209 / 211 | 0:50 · 97 °C | 5:05–5:25 | 3:00–3:20 | 8:05–8:45 | 1:15–1:30 | 9:20–10:15 |
| 800 g | 209 / 211 / 213 | 0:55 · 95 °C | 5:15–5:35 | 3:05–3:25 | 8:20–9:00 | 1:15–1:30 | 9:35–10:30 |
| 900 g | 211 / 213 / 215 | 1:00 · 93 °C | 5:20–5:40 | 3:10–3:30 | 8:30–9:10 | 1:15–1:30 | 9:45–10:40 |
| 1000 g | 213 / 215 / 217 | 1:05 · 92 °C | 5:25–5:45 | 3:15–3:35 | 8:40–9:20 | 1:15–1:30 | 9:55–10:50 |

`G / S / R` means `GENTLER / STANDARD / STRONGER`. The first-crack and OMNI
drop windows are explanatory sums, not additional stored authorities:

```text
first crack = drying + Maillard
OMNI drop   = drying + Maillard + development
```

Cup-goal offsets continue to modify Maillard, development and ΔBT after the
profile is selected. They do not rewrite this persisted prior.

These are observation/target windows, not promises that an event occurs on a
clock and not commands to force a phase to end. The semantic event and
phase-fraction triggers remain authoritative while the roast is running.

## 3. Base heater templates

All values are percentages and conform to the M10's configured 5% increment.
The preheat row has no heater setpoint, matching the existing control shape.

| Step | Trigger/cue | 500 | 600 | 700 | 800 | 900 | 1000 |
|---|---|---:|---:|---:|---:|---:|---:|
| s1 Preheat | BT 220 °C | — | — | — | — | — | — |
| s2 Charge | charge target | 30 | 35 | 40 | 40 | 45 | 50 |
| s3 End soak | profile soak window | 85 | 90 | 95 | 100 | 100 | 100 |
| s4 Turning point | observed TP | 85 | 90 | 95 | 100 | 100 | 100 |
| s5 Rise | BT 120 °C | 85 | 90 | 95 | 100 | 100 | 100 |
| s6 Rise | BT 135–140 °C | 80 | 85 | 90 | 95 | 100 | 100 |
| s7 Rise | BT 150 °C | 75 | 80 | 85 | 90 | 95 | 100 |
| s8 Rise | BT 158–160 °C | 70 | 75 | 80 | 85 | 90 | 95 |
| s9 Dry end | observed dry end | 65 | 70 | 75 | 80 | 85 | 90 |
| s10 Early Maillard | 20% through Maillard | 60 | 65 | 70 | 75 | 80 | 85 |
| s11 Mid Maillard | 45% through Maillard | 50 | 55 | 60 | 65 | 70 | 75 |
| s12 Late Maillard | 70% through Maillard | 45 | 45 | 50 | 55 | 60 | 65 |
| s13 Approaching FC | 90% through Maillard | 40 | 45 | 45 | 50 | 55 | 60 |
| s14 First crack | observed FC start | 40 | 45 | 45 | 50 | 50 | 55 |
| s15 FC + 0:20 | 20 s after FC | 30 | 35 | 35 | 40 | 40 | 45 |
| s16 FC + 0:50 | 50 s after FC | 20 | 25 | 25 | 30 | 30 | 35 |
| s17 Drop | end of development | 0 | 0 | 0 | 0 | 0 | 0 |

The authored intent is not “add 5% for every 100 g.” Each column is the complete
template for one identity. In particular, 700→800 retains the 40% charge step
while raising the early plateau, and 800→900 retains the 100% plateau while
holding it one cue longer.

## 4. Early-energy patches

`STANDARD` is empty for every profile. `GENTLER` removes one reachable heater
increment from the early plateau without creating a later rise. `STRONGER` adds
one increment where headroom exists, or holds 100% for one additional cue when
the plateau is already saturated.

| Profile | GENTLER overrides | STRONGER overrides |
|---:|---|---|
| 500 g | s3–s5 heater 80 | s3–s5 heater 90 |
| 600 g | s3–s5 heater 85 | s3–s5 heater 95 |
| 700 g | s3–s5 heater 90 | s3–s5 heater 100 |
| 800 g | s3–s5 heater 95 | s6 heater 100 |
| 900 g | s3–s6 heater 95 | s7 heater 100 |
| 1000 g | s3–s7 heater 95 | s8 heater 100 |

No early-energy patch changes airflow, drum speed, step membership or trigger
kind. No patch may exceed the configured 0–100% heater range.

## 5. Trigger templates

Only the end-soak window varies by profile in v1:

| Profile | s3 end-soak window |
|---:|---:|
| 500 g | 0:20–0:25 |
| 600 g | 0:20–0:25 |
| 700 g | 0:15–0:20 |
| 800 g | 0:15–0:20 |
| 900 g | 0:10–0:15 |
| 1000 g | 0:10–0:15 |

All other trigger values retain the existing authored shape:

| Step | Trigger |
|---|---|
| s1 | bead probe 220 °C |
| s2 | time 0 |
| s4 | observed turning point |
| s5 | bead probe 120 °C |
| s6 | bead probe 135–140 °C |
| s7 | bead probe 150 °C |
| s8 | bead probe 158–160 °C |
| s9 | observed dry end |
| s10 / s11 / s12 / s13 | 0.20 / 0.45 / 0.70 / 0.90 through Maillard |
| s14 | observed first-crack start |
| s15 / s16 | 20 / 50 seconds after first-crack start |
| s17 | 1.0 through development |

The phase-fraction triggers remain derived from each profile's own persisted
phase anchors. No absolute Maillard step temperature is introduced.

## 6. Review-only values intentionally shared by all six templates

Shared numbers are independently authored into each profile. They are not
shared object references and do not create a cross-profile update path.

| Field | v1 value | Reason for not varying by batch size |
|---|---:|---|
| Preheat trigger | 220 °C bead probe | Existing M10 authored setup; no verified size-specific preheat rule |
| Airflow s1–s17 | 20, 10, 10, 10, 15, 20, 25, 30, 40, 45, 55, 65, 75, 80, 90, 95, 100% | Airflow can add or remove effective heat depending on the machine state; no M10 airflow-by-load evidence is recorded |
| Drum s1–s17 | 80 RPM | Configured increment is known but verified min/max and load-specific rule are not |
| Dry-end anchor | 165 °C bead probe | Coffee transition/probe hypothesis retained pending same-profile measurement |
| First-crack anchor | 193 °C bead probe | Coffee transition/probe hypothesis retained pending same-profile measurement |

Keeping these values equal is not a claim that load cannot affect them. It says
v1 has not earned a numeric load rule for those fields. Development and ΔBT
are intentionally absent from this table: they belong to the roast-target
baseline and cup-goal policy, not to `m10-batch-prior-v1`.

## 7. Typed authorship reasons

Every generated leaf points to one of these reason IDs and records the complete
human-readable text with the materialisation snapshot.

| Reason ID | Applies to | Authored reason |
|---|---|---|
| `M10_V1_CHARGE_BY_NOMINAL_LOAD` | Three charge targets | Higher configured load is given a modestly higher bead-probe charge hypothesis; values are a closed M10 lookup, not an inferred formula. |
| `M10_V1_HEATER_BY_NOMINAL_LOAD` | Base heater setpoints | Higher configured load receives more sustained early and mid-roast heater input; every value is independently authored and machine-reachable. |
| `M10_V1_SOAK_BY_NOMINAL_LOAD` | s3 trigger window | Lower configured load remains at its reduced charge-step heater longer; higher load reaches its full early plateau sooner. |
| `M10_V1_TP_BY_NOMINAL_LOAD` | TP time/temp expectations | Nominal load is expected to change the bead-probe turning response; these are observations to check, not control triggers. |
| `M10_V1_PHASES_BY_NOMINAL_LOAD` | Drying and Maillard windows | Higher configured load receives slightly later phase expectations even after its stronger heater template. |
| `M10_V1_EARLY_ENERGY_ONE_INCREMENT` | GENTLER/STRONGER patches | The coffee heuristic may move early energy by one reachable 5% step or one additional full-heat cue without mutating the base profile. |
| `M10_V1_RETAIN_AUTHORED_TRIGGERS` | Shared trigger values | Existing M10 cue structure is retained where no load-specific trigger rule has been earned. |
| `M10_V1_RETAIN_AUTHORED_AIRFLOW` | Airflow setpoints | No M10-specific evidence supports a batch-size airflow change in v1. |
| `M10_V1_RETAIN_AUTHORED_DRUM` | Drum setpoints | No verified drum range or load-specific rule supports a change in v1. |
| `M10_V1_RETAIN_PROBE_EVENT_EXPECTATIONS` | Dry end and FC probe expectations | These are M10/probe starting expectations, not universal observed values. They remain stable until same-profile measurement or explicit calibration earns a change. |

## 8. Materialisation and validation rules

- The prior runs only when the exact M10 profile identity exists but has no
  materialised numeric state.
- It reads `profile.nominalBatchSizeG`; it accepts no separate planned weight.
- It receives no lot ID or green-coffee features.
- It writes complete machine/batch prior state into the durable profile once;
  it does not author development or ΔBT. A later read or plan resolution returns
  the persisted profile and its original model snapshot.
- Existing initialised or calibrated profiles are never overwritten by adopting
  this proposal.
- Every numeric leaf, including a value shared by all six rows, is
  `STARTING_GUESS`.
- Same-lot same-profile planning bypasses `generic-v1`; it does not rerun the
  batch prior.
- Other-profile and null-profile history cannot validate, correct or calibrate
  any template value.
- The first same-profile roast may reveal that a template is poor. That result
  belongs to the existing history/calibration workflow, not to a silent rewrite
  of `m10-batch-prior-v1`.

## 9. Approval gate before implementation

Before code is written, review these four deliberate choices:

1. Whether 800 g should remain the centre anchor at the current fixture values.
2. Whether the 203–217 °C total charge envelope is suitably conservative.
3. Whether airflow and drum should remain fixed in v1.
4. Whether the proposed probe/event expectations are defensible M10 starting
   hypotheses. Development and ΔBT are reviewed separately with roast-target
   policy and are not batch-prior outputs.

Approval of this document would approve an authored starting hypothesis only.
It would not approve any value as a machine default.
