import type { ReactNode } from "react";

export function Stamp({ status }: { status: string }) {
  const key = status.trim().toLowerCase();
  return <span className={`stamp stamp--${key}`}>{status}</span>;
}

export function Notice({
  kind = "quiet",
  children,
}: {
  kind?: "quiet" | "error";
  children: ReactNode;
}) {
  return (
    <div className={kind === "error" ? "notice notice--error" : "notice notice--quiet"}>
      {children}
    </div>
  );
}

export function Figure({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <div className="figure">
      <div className="figure__label">{label}</div>
      <div className="figure__value">
        {value}
        {unit === undefined ? null : <span className="figure__unit">{unit}</span>}
      </div>
    </div>
  );
}

export function SectionHead({
  number,
  title,
  note,
}: {
  number: string;
  title: string;
  note?: string;
}) {
  return (
    <div className="section__head">
      <div>
        <span className="section__number">{number}</span>
        <h2 className="section__title">{title}</h2>
      </div>
      {note === undefined ? null : <span className="section__note">{note}</span>}
    </div>
  );
}

export function Pair({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="pair__label">{label}</div>
      <div className="pair__value">{value}</div>
    </div>
  );
}
