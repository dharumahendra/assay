/** Case and juror tables shared by /evm, /evm/cases and /evm/jurors. Server components: the data comes from evm-data. */
import Link from "next/link";
import { IndependencePill, JurorName, StatusPill, usdc } from "./evm";
import { Pill, th } from "./ui";
import { short, type EvmCase, type EvmJuror } from "@/lib/evm";

/** The appeal column: off (v1), open, appealed, upheld, overturned, or none. */
export function appealState(c: EvmCase, now = Math.floor(Date.now() / 1000)): { label: string; tone: "peach" | "lime" | "salmon" | "neutral" | "sky" } | null {
  const ap = c.appeal;
  if (!ap || ap.window === 0) return null;
  const final = c.status === "Completed" || c.status === "Rejected" || c.status === "Voided";
  if (ap.appealRound > 0) return final ? (ap.overturned ? { label: "overturned", tone: "salmon" } : { label: "upheld", tone: "lime" }) : { label: "appeal jury voting", tone: "sky" };
  if (c.status === "Decided" && now <= ap.deadline) return { label: "window open", tone: "peach" };
  return { label: "none", tone: "neutral" };
}

export function CasesTable({ cases }: { cases: EvmCase[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-sm">
        <thead>
          <tr>
            <th className={th}>Case</th>
            <th className={th}>ERC-8183 job</th>
            <th className={th}>Escrow</th>
            <th className={th}>Criteria</th>
            <th className={th}>Votes</th>
            <th className={th}>Jury</th>
            <th className={th}>Appeal</th>
            <th className={th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {cases.map((x) => {
            const ap = appealState(x);
            return (
              <tr key={x.id} className="border-t border-rule">
                <td className="py-3 pr-4">
                  <Link className="font-semibold underline-offset-2 hover:underline" href={`/evm/${x.id}`}>
                    #{x.id}
                  </Link>
                </td>
                <td className="py-3 pr-4">#{x.jobId} · {x.jobStatus}</td>
                <td className="py-3 pr-4">{usdc(x.budget)} mUSDC</td>
                <td className="py-3 pr-4">{x.kinds.length} ({x.kinds.filter((k) => k === 0).length} MUST)</td>
                <td className="py-3 pr-4">{x.commits} committed · {x.reveals} revealed</td>
                <td className="py-3 pr-4">{x.jury.length ? <IndependencePill independent={x.independent} /> : "–"}</td>
                <td className="py-3 pr-4">{ap ? <Pill tone={ap.tone}>{ap.label}</Pill> : <span className="text-faint">off (v1)</span>}</td>
                <td className="py-3 pr-4"><StatusPill status={x.status} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function JurorStatePill({ j }: { j: EvmJuror }) {
  if (j.pruned || j.ensStatus === "retired") return <Pill tone="steel">retired</Pill>;
  if (!j.active) return <Pill tone="neutral">inactive</Pill>;
  return j.ensVerified ? <Pill tone="lime">active</Pill> : <Pill tone="peach">name not verified</Pill>;
}

export function JurorsTable({ jurors, compact = false }: { jurors: EvmJuror[]; compact?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-sm">
        <thead>
          <tr>
            <th className={th}>Juror</th>
            {!compact && <th className={th}>Operator</th>}
            <th className={th}>Model</th>
            <th className={th}>Votes</th>
            <th className={th}>Agreement</th>
            {!compact && <th className={th}>Missed</th>}
            {!compact && <th className={th}>Bond</th>}
            <th className={th}>ERC-8004</th>
            <th className={th}>State</th>
          </tr>
        </thead>
        <tbody>
          {jurors.map((j) => (
            <tr key={j.address} className="border-t border-rule">
              <td className="py-3 pr-4"><JurorName j={j} /></td>
              {!compact && <td className="py-3 pr-4 font-mono">{short(j.operator)}</td>}
              <td className="py-3 pr-4">{j.model}</td>
              <td className="py-3 pr-4">{j.votes}</td>
              <td className="py-3 pr-4">{j.votes ? `${Math.round((100 * j.agreements) / j.votes)}%` : "–"}</td>
              {!compact && <td className="py-3 pr-4">{j.missed}</td>}
              {!compact && <td className="py-3 pr-4">{usdc(j.bond)} mUSDC</td>}
              <td className="py-3 pr-4">{j.erc8004Id !== "0" ? `#${j.erc8004Id}${j.ensip25 ? " · ENSIP-25 ✓" : ""}` : "–"}</td>
              <td className="py-3 pr-4"><JurorStatePill j={j} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
