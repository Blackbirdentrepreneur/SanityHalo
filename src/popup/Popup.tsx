import { useEffect, useState } from "react";
import { siteForHost } from "../content/ai-sites";
import type { TabState } from "../shared/messages";
import { lookupSite, siteOf } from "../shared/settings";
import { KEYS } from "../shared/storage";
import type { Mode, Stats } from "../shared/types";
import { AllSitesCard, Mark, MODE_OPTIONS, Segmented, Switch, useAllSites, useSettings, useStored, useTheme } from "../ui/components";
import { PolicyProof, VerdictHeadline } from "../ui/Verdict";

function openOptions(hash = "") {
  void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html${hash}`) });
  window.close();
}

const CHECK = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);
const EYE = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export function Popup() {
  const [settings, update] = useSettings();
  useTheme(settings?.theme);
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  const [state, setState] = useState<TabState>({});
  const stats = useStored<Stats>(KEYS.stats, { months: {} });
  const [allSites] = useAllSites();

  useEffect(() => {
    // ?tabId= is used by the "Details" button on the page bar (and by tests) to show a specific tab.
    const forced = Number(new URLSearchParams(location.search).get("tabId"));
    if (forced) void chrome.tabs.get(forced).then(setTab, () => setTab(null));
    else void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => setTab(t ?? null));
  }, []);

  useEffect(() => {
    if (tab?.id === undefined) return;
    // Session storage changes often while a page loads; only re-render when this tab's state really changed,
    // so the popup doesn't redraw (and stutter) while you scroll it.
    let last = "";
    const load = () =>
      chrome.runtime.sendMessage({ type: "getTabState", tabId: tab.id }).then((s: TabState) => {
        const json = JSON.stringify(s ?? {});
        if (json === last) return;
        last = json;
        setState(s ?? {});
      });
    void load();
    const onChange = (_: unknown, area: string) => area === "session" && void load();
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, [tab?.id]);

  if (!settings || !tab) return <div style={{ width: 400, minHeight: 200 }} />;

  let url: URL | null = null;
  try {
    url = tab.url ? new URL(tab.url) : null;
  } catch {
    url = null;
  }
  const web = !!url && /^https?:$/.test(url.protocol);
  const site = url ? siteOf(url.hostname) : "";
  const ai = url ? siteForHost(url.hostname, url.pathname) ?? (settings.extraAiSites.some((s) => site === s || site.endsWith("." + s)) ? { name: site } : undefined) : undefined;
  const siteMode = lookupSite(settings.siteModes, site);
  const allowed = lookupSite(settings.allowedServices, site) ?? [];
  const month = new Date().toISOString().slice(0, 7);
  const caught = Object.values(stats.months[month] ?? {}).reduce((a, b) => a + (b ?? 0), 0);
  const v = state.verdict;
  const services = state.report?.services ?? [];
  const readUrl = v && (v.problem === "js_only" || v.problem === "fetch_failed") ? v.policies[0]?.url : undefined;

  const setSiteMode = (m: Mode | "default") => {
    const next = { ...settings.siteModes };
    if (m === "default") delete next[site];
    else next[site] = m;
    void update({ siteModes: next });
  };

  const toggleAllow = (id: string, allow: boolean) => {
    const cur = new Set(settings.allowedServices[site] ?? []);
    if (allow) cur.add(id);
    else {
      cur.delete(id);
      cur.delete("*");
    }
    const next = { ...settings.allowedServices, [site]: [...cur] };
    if (!cur.size) delete next[site];
    void update({ allowedServices: next });
    if (tab.id !== undefined) setTimeout(() => void chrome.tabs.reload(tab.id!), 150);
  };

  const rescan = () => {
    setState({ ...state, scanning: true });
    void chrome.runtime.sendMessage({ type: "rescan", site });
  };

  return (
    <div style={{ width: 400 }}>
      <header className="hdr" style={{ padding: "16px 18px 22px", display: "grid", gap: 14 }}>
        <div className="row between">
          <div className="row" style={{ gap: 8 }}>
            <Mark inv />
            <span style={{ fontSize: 18, fontWeight: 900 }}>Shield</span>
            {settings.member && <span className="pill pro">Member</span>}
          </div>
          <button className="btn btn-link" onClick={() => openOptions()}>
            Settings
          </button>
        </div>

        {!web && allSites !== false && <p className="muted">Open a website to see what it says about AI and what's watching you.</p>}

        {web && settings.policyVerdicts && (allSites || v) && <VerdictHeadline verdict={v} site={site} scanning={state.scanning} />}
        {web && (!settings.policyVerdicts || (allSites === false && !v)) && <h1 style={{ fontSize: 24 }}>{site}</h1>}

        {web && !state.scanning && v?.optOutUrl && (
          <a className="btn btn-primary btn-block" href={v.optOutUrl} target="_blank" rel="noreferrer">
            Turn off AI training
          </a>
        )}
        {web && !state.scanning && readUrl && (
          <a className="btn btn-primary btn-block" href={readUrl} target="_blank" rel="noreferrer">
            Open the policy so Shield can read it
          </a>
        )}
      </header>

      <main style={{ padding: "18px 18px 0", display: "grid", gap: 16 }}>
        {web && ai && (
          <section className="card tinted" aria-label="AI site protection">
            <div className="card-title">
              <h3>{ai.name} is protected</h3>
              <span className="chip cream" style={{ fontSize: 11.5, padding: "2px 9px" }}>
                AI site
              </span>
            </div>
            <p className="small muted" style={{ marginBottom: 10 }}>
              Shield checks what you paste and send here, on this device. Nothing you type leaves it.
            </p>
            <Segmented
              label="Mode on this site"
              value={(siteMode ?? "default") as Mode | "default"}
              options={[{ value: "default" as const, label: `Default (${settings.mode})` }, ...MODE_OPTIONS]}
              onChange={setSiteMode}
            />
          </section>
        )}

        {/* Without access the popup may not even learn the tab's address, so offer access whenever it's missing. */}
        {(web || !url) && allSites === false && <AllSitesCard title={ai ? "Check other sites too" : web ? "See what this site does with AI" : "Check the sites you visit"} />}

        {web && state.mismatch && (
          <section className="card warn" role="status">
            <h3 style={{ marginBottom: 4 }}>Says one thing, does another</h3>
            <p className="small">
              The policy doesn't mention AI, but this page loads {state.mismatch.services.join(" and ")}, an AI chat widget that can read what you type
              {services.filter((s) => s.category === "ai_chat").every((s) => s.blocked) ? ". Shield blocked it." : "."}
            </p>
          </section>
        )}

        {web && settings.policyVerdicts && !state.scanning && v && (
          <section aria-label="What the policy says" className="stack" style={{ gap: 10 }}>
            <h2 style={{ fontSize: 16 }}>What the policy says</h2>
            <PolicyProof verdict={v} onRescan={rescan} />
          </section>
        )}

        {web &&
          (allSites || ai) &&
          (services.length === 0 ? (
            <section className="card row" style={{ gap: 12 }} aria-label="What's watching you">
              <div className="icon-tile green">{CHECK}</div>
              <div className="grow">
                <div style={{ fontSize: 15, fontWeight: 900 }}>Nothing hidden is watching</div>
                <div className="small muted">No AI chat widgets or session recorders on this page.</div>
              </div>
            </section>
          ) : (
            <section className="card stack" style={{ gap: 10 }} aria-label="What's watching you">
              <div className="row" style={{ gap: 12 }}>
                <div className="icon-tile red">{EYE}</div>
                <div className="grow">
                  <div style={{ fontSize: 15, fontWeight: 900 }}>
                    {services.length} hidden {services.length === 1 ? "service" : "services"} on this page
                  </div>
                  <div className="small muted">{settings.scriptBlocking ? "Blocked unless you allow it here." : "Blocking is off in settings."}</div>
                </div>
              </div>
              <ul className="list">
                {services.map((s) => {
                  const isAllowed = allowed.includes("*") || allowed.includes(s.id);
                  return (
                    <li key={s.id}>
                      <div className="grow">
                        <div style={{ fontWeight: 900 }}>{s.name}</div>
                        <div className="small muted">{s.category === "ai_chat" ? "AI chat widget: reads what you type in it" : "Session recorder: can capture keystrokes"}</div>
                      </div>
                      <div className="row" style={{ gap: 8 }}>
                        <span className="small muted">{isAllowed || !settings.scriptBlocking ? "Allowed" : "Blocked"}</span>
                        {settings.scriptBlocking && <Switch label={`Allow ${s.name} on ${site}`} checked={isAllowed} onChange={(on) => toggleAllow(s.id, on)} />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
      </main>

      <footer className="row between" style={{ margin: "16px 0 0", padding: "12px 18px 14px", borderTop: "1px solid var(--line-soft)", gap: 12 }}>
        <span className="notice-legal">
          {caught ? `Caught ${caught} ${caught === 1 ? "leak" : "leaks"} this month. ` : ""}What the policy says, not legal advice. Shield never calls a site
          safe.
        </span>
        <button className="btn btn-link small" onClick={() => openOptions("#manuscripts")} style={{ whiteSpace: "nowrap" }}>
          Manuscripts
        </button>
      </footer>
    </div>
  );
}
