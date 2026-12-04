"use client";

import { useState } from "react";
import { evmClient, readCase, readTimeline, recomputeVerdict, txUrl } from "@/lib/evm";

type Out =
  | { state: "idle" | "running" }
  | { state: "done"; ok: boolean; lines: { ok: boolean | null; text: string; href?: string }[] }
  | { state: "error"; message: string };

/**
 * Runs in the browser against a public RPC (no Assay server in the loop): reads the case and its events, recomputes the
 * majority per criterion and the reasonHash from the reveals, and compares with what the ERC-8183 kernel recorded.
 */
export function VerifyAgainstChain({ caseId }: { caseId: number }) {
  const [out, setOut] = useState<Out>({ state: "idle" });
  const run = async () => {
    setOut({ state: "running" });
    try {
      const c = evmClient();
      const ec = await readCase(c, caseId);
      if (!ec) throw new Error("case not found on-chain");
      const t = await readTimeline(c, ec);
      const v = recomputeVerdict(ec, t);
      const lines: { ok: boolean | null; text: string; href?: string }[] = [];
      const which = t.appealed && v.round === t.appealed.round ? " (the appeal jury)" : t.appealed ? " (the first jury: the appeal formed no quorum)" : "";
      lines.push({ ok: null, text: `read ${t.reveals.filter((r) => r.round === v.round).length} reveal events for round ${v.round}${which} from chain ${c.chain?.id}` });
      lines.push({ ok: null, text: `majority per criterion (PASS needs 2 of 3): [${v.result.join(", ")}] → expected kernel outcome ${v.expected}` });
      if (!t.kernelReason) {
        // v2: decided but still inside the appeal window: check the decision the contract recorded instead
        if (ec.status === "Decided" && t.decided) {
          const passOk = t.decided.pass === (v.expected === "Completed");
          const hashOk = t.decided.reasonHash.toLowerCase() === v.reasonHash.toLowerCase();
          lines.push({ ok: passOk, text: `contract decided ${t.decided.pass ? "PASS" : "FAIL"} (appeal window open until ${new Date(t.decided.appealDeadline * 1000).toISOString().slice(11, 19)} UTC)`, href: txUrl(t.decided.tx) });
          lines.push({ ok: hashOk, text: `recorded reason ${t.decided.reasonHash.slice(0, 18)}… ${hashOk ? "=" : "≠"} recomputed ${v.reasonHash.slice(0, 18)}…` });
          lines.push({ ok: null, text: `kernel job #${ec.jobId} is ${ec.jobStatus}: it settles after the window, or after an appeal` });
          setOut({ state: "done", ok: passOk && hashOk, lines });
          return;
        }
        lines.push({ ok: null, text: `kernel job #${ec.jobId} is ${ec.jobStatus}: not settled by the jury yet` });
        setOut({ state: "done", ok: false, lines });
        return;
      }
      const outcomeOk = t.kernelReason.kind === v.expected;
      lines.push({ ok: outcomeOk, text: `kernel says ${t.kernelReason.kind}`, href: txUrl(t.kernelReason.tx) });
      const hashOk = t.kernelReason.reason.toLowerCase() === v.reasonHash.toLowerCase();
      lines.push({ ok: hashOk, text: `reason on the kernel ${t.kernelReason.reason.slice(0, 18)}… ${hashOk ? "=" : "≠"} recomputed ${v.reasonHash.slice(0, 18)}…` });
      setOut({ state: "done", ok: outcomeOk && hashOk, lines });
    } catch (e) {
      // viem's message carries the whole request body; the short message and details are what a reader needs
      const err = e as { shortMessage?: string; details?: string; message?: string };
      const message = err.shortMessage ? [err.shortMessage, err.details].filter(Boolean).join(" · ") : (err.message ?? String(e));
      setOut({ state: "error", message: `${message}. Public RPCs fail now and then: press the button again.` });
    }
  };
  return (
    <div>
      <button
        type="button"
        onClick={run}
        disabled={out.state === "running"}
        className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60"
      >
        {out.state === "running" ? "Reading the chain…" : "Verify against chain"}
      </button>
      {out.state === "error" && <p className="mt-3 break-words text-sm text-salmon">{out.message}</p>}
      {out.state === "done" && (
        <div className="mt-4 space-y-1.5 text-sm">
          {out.lines.map((l, i) => (
            <p key={i} className="break-words font-mono">
              <span className={l.ok === null ? "text-faint" : l.ok ? "text-act" : "text-salmon"}>{l.ok === null ? "·" : l.ok ? "✓" : "✗"}</span>{" "}
              {l.href ? <a className="underline" href={l.href} target="_blank" rel="noreferrer">{l.text}</a> : l.text}
            </p>
          ))}
          <p className="pt-2 font-semibold">{out.ok ? (out.lines.some((l) => l.text.startsWith("contract decided")) ? "The decision matches the public votes." : "The settlement matches the public votes.") : "Not verified."}</p>
        </div>
      )}
    </div>
  );
}
