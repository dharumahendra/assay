import { Pill } from "./ui";
import { addrUrl, short, type EvmCase, type EvmJuror } from "@/lib/evm";

export const REPO = "https://github.com/dharumahendra/assay";
export const usdc = (raw: string) => (Number(raw) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function StatusPill({ status }: { status: EvmCase["status"] }) {
  const tone = status === "Completed" ? "lime" : status === "Rejected" ? "salmon" : status === "Committing" ? "sky" : status === "Voided" ? "steel" : "neutral";
  return <Pill tone={tone}>{status}</Pill>;
}

/** The honest label from PLAN §2.5 C: shown on every case and on the juror list. */
export function IndependencePill({ independent, operators }: { independent: boolean; operators?: number }) {
  return independent ? (
    <Pill tone="lime">3 different operators</Pill>
  ) : (
    <Pill tone="peach">Not independent{operators !== undefined ? `: ${operators} operator${operators === 1 ? "" : "s"}` : ""}</Pill>
  );
}

export function JurorName({ j }: { j: Pick<EvmJuror, "address" | "ens" | "ensVerified"> }) {
  return (
    <a href={addrUrl(j.address)} target="_blank" rel="noreferrer" className="font-mono text-sm underline-offset-2 hover:underline">
      {j.ens ?? short(j.address)}
      {j.ens && <span className={`ml-1.5 text-xs ${j.ensVerified ? "text-act" : "text-faint"}`}>{j.ensVerified ? "✓ ENS" : "ENS unverified"}</span>}
    </a>
  );
}
