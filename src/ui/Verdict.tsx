import { useState } from "react";
import { clauseLink } from "../policy/analyze";
import { chips, FLAG_LABEL, FLAG_TONE, headline, policyKindLabel, quoteParts, sortedFlags } from "../policy/summary";
import type { PolicyFlag, SiteVerdict } from "../shared/types";
import { formatDate } from "./components";

export function Chips({ verdict }: { verdict?: SiteVerdict }) {
  const list = chips(verdict);
  if (!list.length) return null;
  return (
    <div className="row wrap" style={{ gap: 6 }}>
      {list.map((c) => (
        <span key={c.label} className={`chip ${c.tone}`}>
          {c.label}
        </span>
      ))}
    </div>
  );
}

/** Kicker, one-sentence verdict and chips. Sits in the dark header in the popup. */
export function VerdictHeadline({ verdict, site, scanning }: { verdict?: SiteVerdict; site: string; scanning?: boolean }) {
  const source = verdict ? (verdict.reviewed ? "Human-reviewed" : "Auto-checked") : "Policy check";
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="kicker">
        {site} · {scanning ? "Checking…" : source}
      </div>
      <h1 style={{ fontSize: 25, lineHeight: 1.12 }}>{scanning ? `Reading ${site}'s policy…` : headline(verdict, site)}</h1>
      {!scanning && <Chips verdict={verdict} />}
    </div>
  );
}

export function QuoteCard({ flag, verdict }: { flag: PolicyFlag; verdict: SiteVerdict }) {
  const [full, setFull] = useState(false);
  const parts = quoteParts(flag, full);
  return (
    <div className="quote-card">
      <div className="row between">
        <span className={`what ${FLAG_TONE[flag.category]}`}>{FLAG_LABEL[flag.category]}</span>
        <span className="row" style={{ gap: 6 }}>
          {flag.isNew && <span className="chip cream" style={{ fontSize: 11, padding: "1px 8px" }}>New</span>}
          <span className="tag">{policyKindLabel(verdict, flag.url)}</span>
        </span>
      </div>
      <p className="quote">
        “{parts.before}
        {parts.mark && <mark>{parts.mark}</mark>}
        {parts.after}”
      </p>
      <div className="row wrap" style={{ gap: 14 }}>
        <a href={clauseLink(flag.url, flag.quote)} target="_blank" rel="noreferrer">
          Show in policy →
        </a>
        {(parts.trimmed || full) && (
          <button className="btn btn-link small" onClick={() => setFull(!full)}>
            {full ? "Show less" : "Full clause"}
          </button>
        )}
        {flag.link && flag.category === "opt_out" && (
          <a href={flag.link} target="_blank" rel="noreferrer">
            Opt-out setting
          </a>
        )}
      </div>
    </div>
  );
}

const PROBLEM_TEXT: Record<NonNullable<SiteVerdict["problem"]>, string> = {
  no_policy_found: "Shield couldn't find a privacy policy or terms link on this page.",
  not_english: "Shield v1 only reads English policies.",
  js_only: "This policy only appears after the page runs its scripts. Open it and Shield reads it as you see it.",
  fetch_failed: "Shield couldn't open this site's policy pages in the background. Open one and Shield reads it as you see it.",
};

/** The proof: every flag with its exact clause. Shows two, then "See N more clauses". */
export function PolicyProof({ verdict, onRescan, initial = 2 }: { verdict?: SiteVerdict; onRescan?: () => void; initial?: number }) {
  const [all, setAll] = useState(false);
  if (!verdict) return <p className="empty">Shield hasn't checked this site's policy yet.</p>;
  const flags = sortedFlags(verdict);
  const shown = all ? flags : flags.slice(0, initial);
  return (
    <div className="stack" style={{ gap: 10 }}>
      {verdict.problem && <p className="small muted">{PROBLEM_TEXT[verdict.problem]}</p>}
      {!verdict.problem && !flags.length && (
        <p className="small muted">
          {verdict.policies.length === 1 ? "This policy" : "These policies"} don't mention AI. That isn't a guarantee: a policy is what a company says,
          and silence doesn't mean it won't use AI.
        </p>
      )}
      {shown.map((f, i) => (
        <QuoteCard key={f.quote + i} flag={f} verdict={verdict} />
      ))}
      {flags.length > shown.length && (
        <button className="btn btn-link" style={{ justifySelf: "start" }} onClick={() => setAll(true)}>
          See {flags.length - shown.length} more clause{flags.length - shown.length > 1 ? "s" : ""}
        </button>
      )}
      <div className="row between wrap small muted">
        <span>
          {verdict.policies.map((p, i) => (
            <span key={p.url}>
              {i > 0 && " · "}
              <a href={p.url} target="_blank" rel="noreferrer">
                {p.kind === "privacy" ? "Privacy policy" : p.kind === "terms" ? "Terms" : p.kind === "disclaimer" ? "Disclaimer" : "Policy"}
              </a>
            </span>
          ))}
        </span>
        <span>
          {verdict.reviewed && verdict.changedAt ? `Changed ${formatDate(verdict.changedAt)} · ` : ""}Checked {formatDate(verdict.checkedAt)}
          {!verdict.reviewed && onRescan && (
            <>
              {" · "}
              <button className="btn btn-link small" onClick={onRescan}>
                Check again
              </button>
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/** Older name kept for the settings page's alerts list. */
export function VerdictDetails({ verdict, onRescan }: { verdict?: SiteVerdict; onRescan?: () => void }) {
  return <PolicyProof verdict={verdict} onRescan={onRescan} initial={10} />;
}

export { formatDate };
