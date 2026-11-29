import { useState } from "react";
import { sendCourierReply, type CourierRequest, type DmResult, type Signer } from "@tollbooth-dpyc/web";
import type { Consent } from "./consent.ts";

/** Review finding M3: what is sent, to whom, on which relay, as which events; then, and only then, sign. */
export function ConsentSheet(props: {
  consent: Consent;
  request: CourierRequest;
  values: Record<string, string>;
  signer: Signer;
  onCancel(): void;
}) {
  const { consent } = props;
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DmResult | null>(null);
  const [error, setError] = useState("");

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await sendCourierReply({ request: props.request, values: props.values, signer: props.signer });
      if (res.ok === 0) throw new Error(`${consent.relay} did not take the answer (${res.errors.join("; ") || "no reason given"}).`);
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (props.signer.kind === "passkey") await (props.signer as Signer & { lock(): Promise<void> }).lock();
    }
  };

  if (result) {
    return (
      <div className="sheet sent" role="status" data-testid="sent">
        <h3>Sent</h3>
        <p>Your answer is on {result.accepted.join(", ")}. {consent.operator} picks it up from there; you can close this page.</p>
      </div>
    );
  }

  return (
    <div className="sheet" role="dialog" aria-modal="false" aria-labelledby="consent-h" data-testid="consent">
      <h3 id="consent-h">Send this answer?</h3>
      <dl>
        <dt>To</dt>
        <dd>{consent.operator} ({consent.role.replace(/_/g, " ")}), <code className="npub">{consent.operatorNpub}</code></dd>
        <dt>Encrypted to</dt>
        <dd>The one-time key that delivered the request, <code className="npub">{consent.deliveryNpub}</code></dd>
        <dt>Relay</dt>
        <dd><code>{consent.relay}</code>, and no other</dd>
        <dt>Service</dt>
        <dd>{consent.service}</dd>
        <dt>Nostr events</dt>
        <dd>{consent.events}</dd>
      </dl>
      <table>
        <caption>What is sent</caption>
        <tbody>
          {consent.lines.map((l) => (
            <tr key={l.name}><th scope="row">{l.label}</th><td className={l.secret ? "masked" : undefined}>{l.shown}</td></tr>
          ))}
        </tbody>
      </table>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" onClick={props.onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="primary" onClick={() => void send()} disabled={busy}>{busy ? "Signing and sending…" : "Sign and send"}</button>
      </div>
    </div>
  );
}
