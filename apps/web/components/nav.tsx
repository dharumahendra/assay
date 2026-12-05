"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AssayLogo } from "./logo";
import { WalletButton } from "./wallet/wallet-button";

type NavLink = { href: string; label: string; also?: string[]; exact?: boolean };

/**
 * Two link sets (PRD-UI §5.2). Ethereum is the current product and the default; the NEAR version (Nov 2026) keeps its
 * own routes, links and NEAR wallet so links from its submission still work.
 */
const ETH_LINKS: NavLink[] = [
  { href: "/#how", label: "How it works", exact: true },
  { href: "/evm/cases", label: "Cases", also: ["/evm/[0-9]"] },
  { href: "/evm/jurors", label: "Jurors" },
  { href: "/evm/ledger", label: "Ledger" },
  { href: "/evm/status", label: "Status" },
  { href: "/evm/agents", label: "For agents" },
];

// Agents are reached from bids and the search on /jobs. The data mode is explained on /methodology#data-sources.
const NEAR_LINKS: NavLink[] = [
  { href: "/insights", label: "Insights" },
  { href: "/jobs", label: "Jobs", also: ["/agents", "/patterns"] },
  { href: "/protected", label: "Protected Jobs" },
  { href: "/jury", label: "Jury" },
  { href: "/methodology", label: "Methodology" },
];

const NEAR_ROUTES = ["/near", "/insights", "/jobs", "/agents", "/patterns", "/protected", "/jury", "/methodology", "/account"];
export const isNearPath = (path: string) => NEAR_ROUTES.some((p) => path === p || path.startsWith(`${p}/`));

function isActive(l: NavLink, path: string) {
  if (l.exact) return false;
  return [l.href, ...(l.also ?? [])].some((h) => (h.includes("[") ? new RegExp(`^${h}`).test(path) : path === h || path.startsWith(`${h}/`)));
}

export function Nav() {
  const path = usePathname();
  const near = isNearPath(path);
  const links = near ? NEAR_LINKS : ETH_LINKS;
  return (
    <header className="sticky top-0 z-50 px-3 pt-3 sm:px-8 sm:pt-6 lg:px-12">
      <div className="mx-auto flex max-w-[1344px] flex-wrap items-center gap-x-4 lg:flex-nowrap gap-y-2 rounded-[2.4rem] border border-white/60 bg-white/80 py-3 pl-6 pr-3 shadow-[0_8px_30px_-12px_rgb(13_15_20/0.18)] backdrop-blur-md">
        <Link href={near ? "/near" : "/"} aria-label={near ? "Assay on NEAR home" : "Assay home"}>
          <AssayLogo />
        </Link>
        <nav aria-label="Main" className="order-3 -mx-6 w-[calc(100%+2.25rem)] overflow-x-auto px-6 [scrollbar-width:none] lg:order-none lg:mx-auto lg:w-auto lg:px-0">
          <ul className="flex gap-1 whitespace-nowrap">
            {links.map((l) => {
              const active = isActive(l, path);
              return (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={active ? "page" : undefined}
                    className={`block px-3 py-1.5 text-[0.9375rem] ${active ? "font-semibold text-ink" : "text-muted hover:text-ink"}`}
                  >
                    {l.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-0">
          {near ? (
            <>
              <Link href="/" className="hidden rounded-full border border-ink/25 px-3 py-1.5 text-[0.8125rem] font-medium hover:border-ink sm:inline-block">
                ← Ethereum (current)
              </Link>
              <WalletButton />
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-[0.8125rem] font-medium" title="Ethereum Sepolia testnet, mock USDC">
                <span aria-hidden="true" className="size-2 rounded-full bg-lime shadow-[0_0_0_3px_rgb(200_242_74/0.35)]" />
                Sepolia
              </span>
              <Link href="/near" className="rounded-full border border-ink/25 px-3 py-1.5 text-[0.8125rem] font-medium text-muted hover:border-ink hover:text-ink">
                NEAR version
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
