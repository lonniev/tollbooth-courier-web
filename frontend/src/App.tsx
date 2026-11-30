import { useEffect, useState } from "react";
import { parseCourierLink, type CourierLink, type Signer } from "@tollbooth-dpyc/web";
import { RequestPanel } from "./RequestPanel.tsx";
import { SignerPanel } from "./SignerPanel.tsx";
import { untilText } from "./time.ts";
import { relayHost, serviceMonogram, serviceTitle } from "./words.ts";

type LinkState = { link: CourierLink } | { error: string } | null;

function readLink(): LinkState {
  const hash = location.hash.slice(1);
  if (!hash) return null;
  try { return { link: parseCourierLink(hash) }; } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
}

const lockable = (s: Signer | null) => (s?.kind === "passkey" ? (s as Signer & { lock(): Promise<void> }) : null);

export function App() {
  const [state, setState] = useState<LinkState>(readLink);
  const [signer, setSigner] = useState<Signer | null>(null);

  useEffect(() => {
    const onHash = () => { setState(readLink()); setSigner(null); };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  // Leaving the page wipes an unlocked passkey key at once, not at the end of its window.
  useEffect(() => {
    const onHide = () => { void lockable(signer)?.lock(); };
    addEventListener("pagehide", onHide);
    return () => removeEventListener("pagehide", onHide);
  }, [signer]);

  return (
    <main>
      <p className="brand">Tollbooth Courier</p>
      {state === null ? <Landing /> : "error" in state ? (
        <section className="panel">
          <h1>This courier link cannot be read</h1>
          <p className="error" role="alert">{state.error}</p>
          <p>Ask for the link again, or answer the request in your Nostr client.</p>
        </section>
      ) : (
        <>
          <ServiceCard link={state.link} />
          {signer ? (
            <RequestPanel link={state.link} signer={signer} onSwitchSigner={() => { void lockable(signer)?.lock(); setSigner(null); }} />
          ) : (
            <SignerPanel recipientNpub={state.link.recipientNpub} onSigner={setSigner} />
          )}
        </>
      )}
      <footer>
        <p>Static page, no server, no tracking. Code: <a href="https://github.com/lonniev/tollbooth-courier-web" rel="noreferrer">tollbooth-courier-web</a>.</p>
      </footer>
    </main>
  );
}

function ServiceCard({ link }: { link: CourierLink }) {
  const title = serviceTitle(link.service);
  return (
    <section className="service-card" aria-labelledby="svc-h" data-testid="service-card">
      <div className="service-mark" aria-hidden="true">{serviceMonogram(title)}</div>
      <div className="service-body">
        <h1 id="svc-h">{title}</h1>
        <Countdown expiresAt={link.expiresAt} />
        <p className="chip" title={link.relay}><span className="visually-hidden">Relay </span>{relayHost(link.relay)}</p>
      </div>
    </section>
  );
}

function Countdown({ expiresAt }: { expiresAt: number }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  const expired = expiresAt < now;
  return (
    <p className={expired ? "expiry expired" : "expiry"} aria-live="polite">
      {expired ? `Expired ${untilText(expiresAt, now)}` : `Expires ${untilText(expiresAt, now)}`}
    </p>
  );
}

function Landing() {
  return (
    <section className="panel landing">
      <h1>Open a courier link</h1>
      <p>A Tollbooth service will give you a link to this page when it needs a credential or an approval. Open that link to read and answer the request.</p>
      <details>
        <summary>You can also answer in a Nostr client</summary>
        <p>Pricing Studio, Amber, Clave or a browser extension can answer the same encrypted message, without this page.</p>
      </details>
    </section>
  );
}
