import { Pill } from "./ui";
import { addrUrl, short, type EvmCase, type EvmJuror } from "@/lib/evm";
import type { Source } from "@/lib/evm-data";

export const REPO = "https://github.com/dharumahendra/assay";
export const usdc = (raw: string) => (Number(raw) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });

export function StatusPill({ status }: { status: EvmCase["status"] }) {
  const tone = status === "Completed" ? "lime" : status === "Rejected" ? "salmon" : status === "Committing" ? "sky" : status === "Voided" ? "steel" : status === "Decided" ? "peach" : "neutral";
  return <Pill tone={tone}>{status}</Pill>;
}

/**
 * The honest label from PLAN §2.5 C and §10 K1, shown on every case and on the juror list. The on-chain flag only says
 * the three jurors were posted by three different operator *addresses*; one person can register three addresses, so
 * `true` is not shown as "independent".
 */
export const OPERATOR_NOTE =
  "Operators are self-declared addresses: one person with three addresses and three bonds would also count as three. The flag is not Sybil-resistant.";

export function IndependencePill({ independent, operators }: { independent: boolean; operators?: number }) {
  return independent ? (
    <span title={OPERATOR_NOTE}>
      <Pill tone="lime">3 distinct operator addresses</Pill>
    </span>
  ) : (
    <span title={OPERATOR_NOTE}>
      <Pill tone="peach">Not independent{operators !== undefined ? `: ${operators} operator${operators === 1 ? "" : "s"}` : ""}</Pill>
    </span>
  );
}

/** Says where the page's data came from: the chain just now, or the committed snapshot because the RPC failed. */
export function SourcePill({ source }: { source: Source }) {
  return source.kind === "live" ? (
    <Pill tone="sky">live from chain</Pill>
  ) : (
    <span title={`The public RPC did not answer, so this page shows the snapshot taken ${source.takenAt}. Verify against chain still reads live.`}>
      <Pill tone="neutral">snapshot @ block {source.block}</Pill>
    </span>
  );
}

/** What each final outcome means for the money (PLAN §10 A5). `noQuorum`: Rejected with no majority result. */
export const OUTCOMES = [
  { status: "Completed", tone: "lime", what: "Every MUST criterion passed by 2 of 3.", money: "Provider is paid the escrow. Jurors who revealed split the jury fee." },
  { status: "Rejected", tone: "salmon", what: "A MUST criterion failed (or was UNSURE) by majority.", money: "Client gets the escrow back. Jurors who revealed split the jury fee: the same pay as for Completed." },
  { status: "No quorum", tone: "peach", what: "Fewer than 2 jurors revealed, twice (one restart with a fresh jury).", money: "Client gets the escrow and the jury fee back. No-show jurors lose part of their bond. The provider is not paid (a known limit)." },
  { status: "Decided", tone: "peach", what: "A majority was reached; the appeal window is open (v2).", money: "Nothing moves on the kernel yet. Jurors are already paid. The losing party may pay the appeal fee to have three other jurors judge once; otherwise anyone settles after the window." },
  { status: "Voided", tone: "steel", what: "The job ended on the kernel first (expired and refunded, or rejected before funding).", money: "Client keeps or gets back the escrow through the kernel. Unearned jury fee goes back to the client." },
] as const;

export function OutcomeLegend() {
  return (
    <div className="grid gap-3 text-sm sm:grid-cols-2">
      {OUTCOMES.map((o) => (
        <div key={o.status} className="rounded-2xl border border-rule p-4">
          <Pill tone={o.tone}>{o.status}</Pill>
          <p className="mt-2">{o.what}</p>
          <p className="mt-1 text-muted">{o.money}</p>
        </div>
      ))}
    </div>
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
