import { useEffect, useState, type FormEvent } from "react";
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import {
  connectBunker, COURIER_RP_ID, nip07Signer, npubToHex, PasskeySigner, secretKeySigner, type Signer,
} from "@tollbooth-dpyc/web";
import { keyHolder } from "./keyHolder.ts";
import { enrollPasskey, prfSupport, PrfUnsupportedError, type PrfSupport } from "./passkeySetup.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const credentials = () => navigator.credentials;

const PRF_NOTE = "That passkey cannot keep a key (no PRF). Fill from a password manager, or use a bunker.";

/** The pubkey an nsec is for, or a reason it is not an nsec. The decoded bytes are wiped. */
function nsecPubkey(nsec: string): string {
  const d = nip19.decode(nsec.trim());
  if (d.type !== "nsec") throw new Error("That is not an nsec1… key.");
  const sk = d.data as Uint8Array;
  try { return getPublicKey(sk); } finally { sk.fill(0); }
}

function signerFromNsec(nsec: string, recipientHex: string, recipientNpub: string): Signer {
  const d = nip19.decode(nsec.trim());
  if (d.type !== "nsec") throw new Error("That is not an nsec1… key.");
  const sk = d.data as Uint8Array;
  try {
    const pubkey = getPublicKey(sk);
    if (pubkey !== recipientHex) {
      throw new Error(`That nsec is for ${nip19.npubEncode(pubkey)}, but this request is for ${recipientNpub}.`);
    }
    return secretKeySigner(sk);
  } finally { sk.fill(0); }
}

export function SignerPanel(props: { recipientNpub: string; onSigner(signer: Signer): void }) {
  const recipientHex = npubToHex(props.recipientNpub);
  const [stored, setStored] = useState<string[] | null>(null);
  const [prf, setPrf] = useState<PrfSupport>("unknown");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [prfFailed, setPrfFailed] = useState(false);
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
    setPrfFailed(false);
    try { await work(); } catch (e) {
      if (e instanceof PrfUnsupportedError) { setPrfFailed(true); setError(PRF_NOTE); }
      else setError(message(e));
    } finally { setBusy(false); }
  };

  const unlock = () => run(async () => {
    props.onSigner(await PasskeySigner.unlock({ channel: keyHolder(), rpId: COURIER_RP_ID, pubkey: recipientHex }));
  });

  const openFilled = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      props.onSigner(signerFromNsec(nsec, recipientHex, props.recipientNpub));
      setNsec("");
    });
  };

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

  const useBunker = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const signer = await connectBunker(bunker, generateSecretKey(), { onauth: setAuthUrl, timeoutMs: 120_000 });
      props.onSigner(signer);
    });
  };

  const hasKey = stored?.includes(recipientHex) ?? false;
  const canPrf = prf !== "no";
  const filled = nsec.trim().length > 0;

  return (
    <section className="panel gate" aria-labelledby="signer-h">
      <h2 id="signer-h" className="visually-hidden">Your key</h2>
      <p className="lead">Unlock to read this request.</p>

      {stored === null ? <p aria-live="polite">Looking for a key on this device…</p> : (
        <div className="key-options">
          {hasKey && (
            <div className="key-option">
              <button type="button" className="action primary" disabled={busy} onClick={unlock}>Unlock with passkey</button>
            </div>
          )}

          <form className="key-option" onSubmit={openFilled} autoComplete="on">
            <h3>Fill from my password manager</h3>
            <label htmlFor="courier-user">Request npub</label>
            <input
              id="courier-user" name="username" type="text" autoComplete="username"
              value={props.recipientNpub} readOnly spellCheck={false}
            />
            <label htmlFor="nsec">Your nsec</label>
            <input
              id="nsec" name="password" type="password" autoComplete="current-password"
              spellCheck={false} value={nsec} placeholder="nsec1…"
              onChange={(e) => setNsec(e.target.value)}
            />
            <button type="submit" className="action primary" disabled={busy || !filled}>Open with this key</button>
            {filled && canPrf && (
              <button type="button" className="action" disabled={busy} onClick={importKey}>Keep this key with a passkey</button>
            )}
          </form>

          <form className="key-option" onSubmit={useBunker}>
            <h3>Use a bunker</h3>
            <label htmlFor="bunker">Bunker link or name@domain (NIP-46)</label>
            <input id="bunker" type="text" autoComplete="off" spellCheck={false} value={bunker}
              onChange={(e) => setBunker(e.target.value)} placeholder="bunker://… or name@domain" />
            <button type="submit" className="action" disabled={busy || !bunker.trim()}>Connect bunker</button>
            {authUrl && (
              <p>Your bunker asks you to approve this page at:{" "}
                {authUrl.startsWith("https://") ? <a href={authUrl} target="_blank" rel="noreferrer noopener">{authUrl}</a> : <code>{authUrl}</code>}
              </p>
            )}
          </form>

          <div className="key-option">
            {extension ? (
              <button type="button" className="action" disabled={busy} onClick={useExtension}>Nostr extension</button>
            ) : (
              <p className="note">No Nostr extension that can encrypt NIP-44 was found.</p>
            )}
          </div>
        </div>
      )}

      <details>
        <summary>No Nostr key yet?</summary>
        <p>Make a new key on this device. You will see its nsec once; write it down. A new key is a new identity, so it cannot answer this request; give its npub to whoever asked, and they can ask again.</p>
        <button type="button" disabled={busy || !canPrf} onClick={generate}>Make a new key</button>
      </details>

      {shown && (
        <div className="shown" role="alert">
          <p><strong>Your new nsec, shown once.</strong> Write it down now. Anyone who has it is you; this page will not show it again.</p>
          <code className="secret">{shown.nsec}</code>
          <p>Its npub: <code className="npub">{shown.npub}</code></p>
          <button type="button" onClick={() => setShown(null)}>I have written it down</button>
        </div>
      )}

      {busy && <p aria-live="polite">Waiting…</p>}
      {error && <p className={prfFailed ? "note" : "error"} role={prfFailed ? "status" : "alert"}>{error}</p>}
    </section>
  );
}
