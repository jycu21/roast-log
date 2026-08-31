import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Flame, Gauge, Pencil, Thermometer } from "lucide-react";
import type { Machine } from "../../../shared/api/contracts";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { QuickEntryButton } from "../../../shared/nav/quick-entry-button";
import { Badge } from "../../../shared/ui/badge";
import { PageHeader } from "../../../shared/ui/page-header";
import { EmptyState, RouteNotFound, RoutePending } from "../../../shared/ui/route-states";
import { Section } from "../../../shared/ui/section";
import { useMachineProfiles, useRoasters } from "../hooks/use-roasters";
import { RoasterSheet } from "./roaster-sheet";

export function RoasterDetail({ roasterId }: { roasterId: string }) {
  const catalogue = useRoasters();
  const [editing, setEditing] = useState(false);
  const machine = catalogue.roasters.find((row) => row.id === roasterId) ?? null;
  const profileRead = useMachineProfiles(machine?.id ?? null);

  if (catalogue.error) return <AppErrorBoundary error={catalogue.error} />;
  if (catalogue.loading && !machine) return <RoutePending />;
  if (!machine) {
    return <RouteNotFound title="No such roaster." detail="This machine is not in the configured catalogue." />;
  }

  const makeModel = [machine.manufacturer, machine.model].filter(Boolean).join(" · ");
  const traits = machine.heatingTraits
    .map((trait) => trait.label ?? trait.type.toLowerCase().replaceAll("_", " "))
    .join(" · ");

  return (
    <div className="mx-auto max-w-[1180px]">
      <PageHeader eyebrow={`Roasters · ${machine.name}`} title={machine.name}>
        <QuickEntryButton label="Use for a roast" className="hidden min-[761px]:flex" />
      </PageHeader>

      <Link to="/roasters" className="flex w-max items-center gap-2 text-12 text-muted hover:text-brown-dark">
        <ArrowLeft size={15} aria-hidden /> Back to roasters
      </Link>

      <div className="mt-8 flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="font-mono text-9 font-bold tracking-eyebrow uppercase text-muted">
            {makeModel || "Custom machine"}{machine.nominalCapacityMaxG > 0 ? ` · ${capacity(machine)}` : ""}
          </p>
          <h2 className="mt-2 text-34 font-bold tracking-title sm:text-40">{machine.name}</h2>
          <div className="mt-3 flex gap-2">
            <Badge tone={machine.active ? "sage" : "neutral"}>{machine.active ? "Configured" : "Retired"}</Badge>
            {machine.legacyTypeText ? <Badge tone="brown">{machine.legacyTypeText}</Badge> : null}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="flex min-h-10 items-center gap-2 rule-ink px-3 text-10 font-bold uppercase"
        >
          <Pencil size={14} aria-hidden /> Edit roaster
        </button>
      </div>

      <Section eyebrow="Overview" title={machine.legacyTypeText || traits || "Configured machine"}>
        <p className="max-w-[680px] text-17 leading-[1.5]">
          {machine.controlChannels.length > 0
            ? "Execution uses this machine's configured control channels and observable sensors."
            : "Manual roast logging is available. No adjustable channels are configured."}
        </p>
        <p className="mt-6 max-w-[760px] border-l-[3px] border-l-brown bg-surface-soft px-4 py-3 text-11">
          <b>Capability boundary.</b> No numeric translation from another roaster.
        </p>
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section eyebrow="Controls" title="What can be adjusted" className="mb-0">
          <ConfigList empty="No adjustable controls are configured.">
            {machine.controlChannels
              .slice()
              .sort((a, b) => a.ordinal - b.ordinal)
              .map((channel) => <ControlRow key={channel.id} channel={channel} />)}
          </ConfigList>
        </Section>

        <Section eyebrow="Sensors" title="What can be observed" className="mb-0">
          <ConfigList empty="No sensors are configured.">
            {machine.sensors.map((sensor) => <SensorRow key={sensor.id} sensor={sensor} />)}
          </ConfigList>
        </Section>
      </div>

      <Section eyebrow="Batch profiles" title="Exact evidence boundaries">
        {profileRead.error ? <AppErrorBoundary error={profileRead.error} /> : null}
        {profileRead.loading ? <RoutePending /> : null}
        {!profileRead.loading && profileRead.profiles.length === 0 ? (
          <EmptyState>No batch profiles are configured. Roast logging remains available.</EmptyState>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {profileRead.profiles.map((profile) => (
            <span key={profile.id} className="rule-hair bg-white px-3 py-2 font-mono text-11">
              {profile.nominalBatchSizeG} g · revision {profile.revision}
            </span>
          ))}
        </div>
      </Section>

      <Section eyebrow="Planning support" title={machine.firstRoastHeuristicId ? "Available" : "Manual logging only"}>
        <div className="flex items-start gap-3">
          <Gauge size={18} aria-hidden className="mt-0.5 text-brown" />
          <p className="max-w-[720px] text-12 text-muted">
            {machine.firstRoastHeuristicId
              ? "This machine has authored first-roast planning support. A plan still requires an exact batch profile."
              : "No first-roast planning rule is configured. The machine can log roasts without claiming unsupported numeric guidance."}
          </p>
        </div>
      </Section>

      {editing ? (
        <RoasterSheet
          roaster={machine}
          onDismiss={() => setEditing(false)}
          onSave={(input) =>
            catalogue.save(machine.id, {
              name: input.name,
              typeText: input.typeText,
              active: input.active,
            })
          }
          onDelete={() => catalogue.remove(machine.id)}
        />
      ) : null}
    </div>
  );
}

function ConfigList({ children, empty }: { children: React.ReactNode; empty: string }) {
  const count = Array.isArray(children) ? children.length : children ? 1 : 0;
  return count === 0 ? <p className="py-5 text-12 text-muted">{empty}</p> : <div className="rule-hair bg-white">{children}</div>;
}

function ControlRow({ channel }: { channel: Machine["controlChannels"][number] }) {
  const range = channel.min == null || channel.max == null ? "Range not verified" : `${channel.min}–${channel.max}`;
  return (
    <div className="grid min-h-[72px] grid-cols-[28px_1fr_auto] items-center gap-3 rule-b-hair p-3 last:border-b-0">
      <Flame size={16} aria-hidden className="text-brown" />
      <div>
        <b className="text-14">{channel.label}</b>
        <p className="mt-1 font-mono text-10 text-muted">
          {unit(channel.unit, channel.unitLabel)} · {range} · step {channel.increment}
        </p>
      </div>
      <Badge tone="blue">Configured</Badge>
    </div>
  );
}

function SensorRow({ sensor }: { sensor: Machine["sensors"][number] }) {
  return (
    <div className="grid min-h-[72px] grid-cols-[28px_1fr_auto] items-center gap-3 rule-b-hair p-3 last:border-b-0">
      <Thermometer size={16} aria-hidden className="text-sage" />
      <div>
        <b className="text-14">{sensor.label}</b>
        <p className="mt-1 font-mono text-10 text-muted">
          {sensor.kind.toLowerCase().replaceAll("_", " ")} · {unit(sensor.unit, sensor.unitLabel)}
        </p>
      </div>
      <Badge tone="sage">Available</Badge>
    </div>
  );
}

const unit = (value: string, label?: string): string =>
  label ?? ({ PERCENT: "%", RPM: "RPM", KPA: "kPa", CELSIUS: "°C", OTHER: "unit" }[value] ?? value);

const capacity = (machine: Machine): string => {
  const grams = (value: number) => value >= 1000 && value % 1000 === 0 ? `${value / 1000} kg` : `${value} g`;
  return `${grams(machine.nominalCapacityMinG)}–${grams(machine.nominalCapacityMaxG)}`;
};
