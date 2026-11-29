import { useCallback, useEffect, useState } from "react";
import { nip19 } from "nostr-tools";
import {
  CourierFormError, findCourierRequest, initialValues, type CourierLink, type CourierRequest, type Signer,
} from "@tollbooth-dpyc/web";
import { ConsentSheet } from "./ConsentSheet.tsx";
import { consentFor, type Consent } from "./consent.ts";
import { registry } from "./registryCache.ts";
import { judgeRequest, type Trust } from "./trust.ts";

type Loaded = { request: CourierRequest; trust: Trust };
type State = { phase: "loading" } | { phase: "none" } | { phase: "error"; message: string } | ({ phase: "loaded" } & Loaded);

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const KIND_LABEL = { credentials: "Credentials request", approval: "Approval request" } as const;

export function RequestPanel(props: { link: CourierLink; signer: Signer; onSwitchSigner(): void }) {
  const { link, signer } = props;
  const [state, setState] = useState<State>({ phase: "loading" });
  const [values, setValues] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState<Consent | null>(null);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const request = await findCourierRequest({ link, signer });
      if (!request) { setState({ phase: "none" }); return; }
      const trust = await judgeRequest(request, link, registry);
      if (request.form) setValues(initialValues(request.form));
      setState({ phase: "loaded", request, trust });
    } catch (e) {
      setState({ phase: "error", message: message(e) });
    }
  }, [link, signer]);

  useEffect(() => { void load(); }, [load]);

  if (state.phase === "loading") return <section className="panel"><p aria-live="polite">Reading the request from {link.relay}…</p></section>;
  if (state.phase === "none") {
    return (
      <section className="panel">
        <h2>No request found</h2>
        <p>Nothing on {link.relay} for this key carries this link's request phrase. It may have expired, been answered already, or been sent to another key.</p>
        <button type="button" onClick={() => void load()}>Look again</button>
      </section>
    );
  }
  if (state.phase === "error") {
    return (
      <section className="panel">
        <h2>The request could not be read</h2>
        <p className="error" role="alert">{state.message}</p>
        <button type="button" onClick={() => void load()}>Try again</button>{" "}
        <button type="button" onClick={props.onSwitchSigner}>Use another key</button>
      </section>
    );
  }

  const { request, trust } = state;
  const form = request.form;
  const disabled = !trust.ok;

  const review = () => {
    if (!trust.ok) return;
    setFormError("");
    try { setConsent(consentFor(request, trust.operator, trust.operatorNpub, values)); } catch (e) {
      if (e instanceof CourierFormError) setFormError(e.message); else throw e;
    }
  };

  return (
    <section className="panel" aria-labelledby="request-h">
      {trust.ok ? (
        <div className="verdict ok" data-testid="verdict">
          <p><strong>From {trust.operator.displayName}</strong>, a registered DPYC {trust.operator.role.replace(/_/g, " ")}.</p>
          <p className="small">Operator key <code className="npub">{trust.operatorNpub}</code>, checked against the DPYC registry.</p>
        </div>
      ) : (
        <div className="verdict refused" data-testid="verdict" role="alert">
          <p><strong>This page will not answer this request.</strong> {trust.reason}</p>
          <p className="small">If you expected it, ask for a new request, or answer it in your Nostr client. What it says is shown below as text only.</p>
          {trust.retry && <button type="button" onClick={() => void load()}>Check again</button>}
        </div>
      )}
      {trust.warnings.map((w) => <p key={w} className="warning">{w}</p>)}

      {form ? (
        <form onSubmit={(e) => { e.preventDefault(); review(); }} noValidate>
          <p className="kind">{KIND_LABEL[form.kind]} · {form.service}</p>
          <h2 id="request-h">{form.title}</h2>
          {form.description && <p className="description">{form.description}</p>}
          {form.peerNpub && <p>This would let <code className="npub">{form.peerNpub}</code> see your account.</p>}
          {form.patronNpub && <p>Asked for by <code className="npub">{form.patronNpub}</code>.</p>}
          {form.fields.map((f) => (
            <div className="field" key={f.name}>
              <label htmlFor={`f-${f.name}`}>{f.title}{f.required ? " (required)" : ""}</label>
              {f.description && <p className="hint" id={`d-${f.name}`}>{f.description}</p>}
              <input
                id={`f-${f.name}`} name={f.name} disabled={disabled}
                type={f.sensitive ? "password" : "text"} autoComplete="off" spellCheck={false}
                aria-describedby={f.description ? `d-${f.name}` : undefined}
                list={f.examples?.length ? `x-${f.name}` : undefined}
                value={values[f.name] ?? ""}
                onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
              />
              {f.examples?.length ? <datalist id={`x-${f.name}`}>{f.examples.map((x) => <option key={x} value={x} />)}</datalist> : null}
            </div>
          ))}
          {formError && <p className="error" role="alert">{formError}</p>}
          <button type="submit" className="primary" disabled={disabled}>Review your answer</button>
        </form>
      ) : (
        <>
          <h2 id="request-h">The request</h2>
          <pre className="dm">{request.dm.content}</pre>
        </>
      )}
      <p className="small">Delivered by <code className="npub">{nip19.npubEncode(request.dm.senderPubkey)}</code> on {link.relay}.</p>

      {consent && trust.ok && (
        <ConsentSheet consent={consent} request={request} values={values} signer={signer} onCancel={() => setConsent(null)} />
      )}
    </section>
  );
}
