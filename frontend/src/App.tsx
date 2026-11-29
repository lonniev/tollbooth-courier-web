import { useEffect, useState } from "react";
import { parseCourierLink, type CourierLink, type Signer } from "@tollbooth-dpyc/web";
import { RequestPanel } from "./RequestPanel.tsx";
import { SignerPanel } from "./SignerPanel.tsx";
import { untilText } from "./time.ts";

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
      <header>
        <h1>Tollbooth Courier</h1>
        <p className="tagline">Read and answer a Secure Courier request. Your key stays on this device.</p>
      </header>
      {state === null ? <Landing /> : "error" in state ? (
        <section className="panel">
          <h2>This courier link cannot be read</h2>
          <p className="error" role="alert">{state.error}</p>
          <p>Ask for the link again, or answer the request in your Nostr client.</p>
        </section>
      ) : (
        <>
          <LinkHints link={state.link} />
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

function LinkHints({ link }: { link: CourierLink }) {
  const now = Math.floor(Date.now() / 1000);
  const expired = link.expiresAt < now;
  return (
    <section className="panel hints" aria-label="What the link says">
      <p className="small">What the link says. These are hints: the page checks them against the request itself.</p>
      <dl>
        <dt>Service</dt><dd>{link.service}</dd>
        <dt>Expires</dt>
        <dd className={expired ? "error" : undefined}>
          {new Date(link.expiresAt * 1000).toLocaleString()} ({untilText(link.expiresAt, now)})
        </dd>
        <dt>Relay</dt><dd><code>{link.relay}</code></dd>
      </dl>
    </section>
  );
}

function Landing() {
  return (
    <section className="panel">
      <h2>Open a courier link</h2>
      <p>When a Tollbooth DPYC service needs a credential or an approval from you, it sends an encrypted Nostr message and gives your assistant a link to this page. Open that link here to read and answer the request.</p>
      <p>If you use a Nostr client (Pricing Studio, Amber, Clave or a browser extension), you can answer the request there instead.</p>
    </section>
  );
}
