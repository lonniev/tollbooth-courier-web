import { useEffect, useState } from "react";
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import {
  connectBunker, COURIER_RP_ID, nip07Signer, npubToHex, PasskeySigner, type Signer,
} from "@tollbooth-dpyc/web";
import { keyHolder } from "./keyHolder.ts";
import { enrollPasskey, prfSupport, PrfUnsupportedError, type PrfSupport } from "./passkeySetup.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const credentials = () => navigator.credentials;

/** The pubkey an nsec is for, or a reason it is not an nsec. The decoded bytes are wiped. */
function nsecPubkey(nsec: string): string {
  const d = nip19.decode(nsec.trim());
  if (d.type !== "nsec") throw new Error("That is not an nsec1… key.");
  const sk = d.data as Uint8Array;
  try { return getPublicKey(sk); } finally { sk.fill(0); }
}

export function SignerPanel(props: { recipientNpub: string; onSigner(signer: Signer): void }) {
  const recipientHex = npubToHex(props.recipientNpub);
  const [stored, setStored] = useState<string[] | null>(null);
  const [prf, setPrf] = useState<PrfSupport>("unknown");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [nsec, setNsec] = useState("");
  const [shown, setShown] = useState<{ nsec: string; npub: string } | null>(null);
  const [bunker, setBunker] = useState("");
  const [authUrl, setAuthUrl] = useState("");
  const extension = nip07Signer();

  useEffect(() => {
    PasskeySigner.stored().then(setStored, () => setStored([]));
    prfSupport().then(setPrf);
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await work(); } catch (e) {
      setError(e instanceof PrfUnsupportedError
        ? "This browser or passkey cannot keep a key (it lacks WebAuthn PRF). Use a Nostr extension or a bunker below."
        : message(e));
    } finally { setBusy(false); }
  };

  const unlock = () => run(async () => {
    props.onSigner(await PasskeySigner.unlock({ channel: keyHolder(), rpId: COURIER_RP_ID, pubkey: recipientHex }));
  });

  const importKey = () => run(async () => {
    const pubkey = nsecPubkey(nsec);
    if (pubkey !== recipientHex) {
      throw new Error(`That nsec is for ${nip19.npubEncode(pubkey)}, but this request is for ${props.recipientNpub}.`);
    }
    const { signer } = await enrollPasskey({ channel: keyHolder(), rpId: COURIER_RP_ID, credentials: credentials(), nsec });
    setNsec("");
    props.onSigner(signer);
  });

  const generate = () => run(async () => {
    const { signer, nsecShownOnce } = await enrollPasskey({ channel: keyHolder(), rpId: COURIER_RP_ID, credentials: credentials() });
    await signer.lock();
    setShown({ nsec: nsecShownOnce ?? "", npub: nip19.npubEncode(signer.pubkey) });
    setStored(await PasskeySigner.stored());
  });

  const useExtension = () => run(async () => { if (extension) props.onSigner(extension); });

  const useBunker = () => run(async () => {
    const signer = await connectBunker(bunker, generateSecretKey(), { onauth: setAuthUrl, timeoutMs: 120_000 });
    props.onSigner(signer);
  });

  const hasKey = stored?.includes(recipientHex) ?? false;
  const noPrf = prf === "no";

  return (
    <section className="panel" aria-labelledby="signer-h">
      <h2 id="signer-h">Your key</h2>
      <p>This request is for <code className="npub">{props.recipientNpub}</code>. Open it with that key. The key never leaves this device.</p>

      {stored === null ? <p>Looking for a key on this device…</p> : hasKey ? (
        <div className="choice">
          <p>This device keeps that key behind a passkey.</p>
          <button type="button" className="primary" disabled={busy} onClick={unlock}>Unlock with your passkey</button>
        </div>
      ) : noPrf ? (
        <p className="note">This browser cannot keep a key behind a passkey (it lacks WebAuthn PRF). Use a Nostr extension or a bunker below.</p>
      ) : (
        <div className="choice">
          <p>Keep that key on this device, behind a passkey. Paste its nsec once; it is wrapped under the passkey and stored only here. There is no recovery: if you lose your nsec, you lose everything linked to it.</p>
          <label htmlFor="nsec">Your nsec</label>
          <input id="nsec" type="password" autoComplete="off" spellCheck={false} value={nsec}
            onChange={(e) => setNsec(e.target.value)} placeholder="nsec1…" />
          <button type="button" className="primary" disabled={busy || !nsec.trim()} onClick={importKey}>Keep this key with a passkey</button>
          <details>
            <summary>No Nostr key yet?</summary>
            <p>Make a new key on this device. You will see its nsec once; write it down. A new key is a new identity, so it cannot answer this request; give its npub to whoever asked, and they can ask again.</p>
            <button type="button" disabled={busy} onClick={generate}>Make a new key</button>
          </details>
        </div>
      )}

      {shown && (
        <div className="shown" role="alert">
          <p><strong>Your new nsec, shown once.</strong> Write it down now. Anyone who has it is you; this page will not show it again.</p>
          <code className="secret">{shown.nsec}</code>
          <p>Its npub: <code className="npub">{shown.npub}</code></p>
          <button type="button" onClick={() => setShown(null)}>I have written it down</button>
        </div>
      )}

      <details className="others">
        <summary>Use another signer</summary>
        {extension ? (
          <button type="button" disabled={busy} onClick={useExtension}>Use my browser extension (NIP-07)</button>
        ) : <p>No Nostr extension that can encrypt NIP-44 was found.</p>}
        <label htmlFor="bunker">Bunker (NIP-46): a bunker:// link or a name@domain address</label>
        <input id="bunker" type="text" autoComplete="off" spellCheck={false} value={bunker}
          onChange={(e) => setBunker(e.target.value)} placeholder="bunker://… or name@domain" />
        <button type="button" disabled={busy || !bunker.trim()} onClick={useBunker}>Connect</button>
        {authUrl && (
          <p>Your bunker asks you to approve this page at:{" "}
            {authUrl.startsWith("https://") ? <a href={authUrl} target="_blank" rel="noreferrer noopener">{authUrl}</a> : <code>{authUrl}</code>}
          </p>
        )}
      </details>

      {busy && <p aria-live="polite">Waiting…</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
