// The small window that asks for Touch ID (Chrome). The worker opens it with an id, gives it a fresh
// challenge to sign, and checks the signature itself: this page can't say "yes" on its own.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../ui/app.css";
import { b64url, fromB64url, type HumanReason } from "../shared/human";
import { Mark, useTheme } from "../ui/components";
import { getSettings } from "../shared/storage";

const id = new URLSearchParams(location.search).get("id") ?? "";

type Phase = "asking" | "failed" | "expired";

function Confirm() {
  const [theme, setTheme] = useState<"auto" | "light" | "dark">();
  useEffect(() => void getSettings().then((s) => setTheme(s.theme)), []);
  useTheme(theme);
  const [info, setInfo] = useState<{ challenge: string; credentialId: string; reason: HumanReason; what: string } | null>(null);
  const [phase, setPhase] = useState<Phase>("asking");

  const ask = async (c = info) => {
    if (!c) return;
    setPhase("asking");
    try {
      const cred = (await navigator.credentials.get({
        publicKey: {
          challenge: fromB64url(c.challenge),
          allowCredentials: [{ type: "public-key", id: fromB64url(c.credentialId) }],
          userVerification: "required",
          timeout: 60_000,
        },
      })) as PublicKeyCredential | null;
      if (!cred) throw new Error("no credential");
      const r = cred.response as AuthenticatorAssertionResponse;
      const res = (await chrome.runtime.sendMessage({
        type: "humanAssertion",
        id,
        assertion: {
          credentialId: b64url(cred.rawId),
          clientDataJSON: b64url(r.clientDataJSON),
          authenticatorData: b64url(r.authenticatorData),
          signature: b64url(r.signature),
        },
      })) as { ok: boolean };
      if (res?.ok) window.close(); // the worker closes it too
      else setPhase("failed");
    } catch {
      setPhase("failed");
    }
  };

  useEffect(() => {
    void chrome.runtime.sendMessage({ type: "humanChallenge", id }).then((c) => {
      if (!c) return setPhase("expired");
      setInfo(c);
      void ask(c);
    });
  }, []);

  // The worker closes this window once it has the answer.
  const cancel = () => void chrome.runtime.sendMessage({ type: "humanCancel", id }).finally(() => window.close());

  return (
    <main className="stack" style={{ padding: 24, gap: 16 }}>
      <div className="row" style={{ gap: 10 }}>
        <Mark size={28} />
        <strong style={{ fontSize: 17 }}>Sanity Shield</strong>
      </div>
      <h1 style={{ fontSize: 22, margin: 0 }}>Confirm it's you</h1>
      {phase === "expired" ? (
        <p className="muted">This request has ended. Close this window and try again.</p>
      ) : (
        <p className="muted">
          Use Touch ID to {info?.what ?? "continue"}. This makes sure a person, not an AI agent using this computer, made the choice.
        </p>
      )}
      {phase === "failed" && <p className="small">Not confirmed. Try again, or cancel.</p>}
      <div className="row" style={{ gap: 8 }}>
        {phase === "failed" && (
          <button className="btn btn-primary" onClick={() => void ask()}>
            Try again
          </button>
        )}
        <button className="btn btn-outline" onClick={cancel}>
          Cancel
        </button>
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Confirm />);
