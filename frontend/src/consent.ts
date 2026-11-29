/**
 * What the patron agrees to before anything is signed (review finding M3):
 * the exact reply, who it goes to, on which relay, and as which Nostr events.
 *
 * Built from `buildCourierReply`'s own output, so the sheet lists exactly the
 * keys that are sent, the two constants included. Secret values are never
 * shown back; the sheet says only how long they are.
 */

import { nip19 } from "nostr-tools";
import { buildCourierReply, type CourierRequest } from "@tollbooth-dpyc/web";
import type { Member } from "./registry.ts";

export interface ConsentLine {
  name: string;
  label: string;
  shown: string;
  secret: boolean;
}

export interface Consent {
  operator: string;
  role: string;
  operatorNpub: string;
  /** The one-time key that delivered the request; the answer is encrypted to it. */
  deliveryNpub: string;
  relay: string;
  service: string;
  events: string;
  lines: ConsentLine[];
}

export const REPLY_EVENTS =
  "A NIP-17 direct message: a kind 14 message quoting the request, sealed in a kind 13 event signed by your key, inside a kind 1059 gift wrap from a one-time key. Nothing else is signed.";

const CONSTANT_LABELS: Record<string, string> = { nonce: "Request phrase", rendezvous_relay: "Reply relay" };

/** Throws CourierFormError when the answer is not complete. */
export function consentFor(request: CourierRequest, operator: Member, operatorNpub: string, values: Record<string, string>): Consent {
  const form = request.form!;
  const reply = JSON.parse(buildCourierReply(form, values)) as Record<string, string>;
  const fields = new Map(form.fields.map((f) => [f.name, f]));
  const lines = Object.entries(reply).map(([name, value]) => {
    const field = fields.get(name);
    const secret = field?.sensitive ?? false;
    const label = field?.title ?? CONSTANT_LABELS[name] ?? name;
    return { name, label, secret, shown: secret ? `hidden (${[...value].length} characters)` : value };
  });
  return {
    operator: operator.displayName,
    role: operator.role,
    operatorNpub,
    deliveryNpub: nip19.npubEncode(request.dm.senderPubkey),
    relay: form.rendezvousRelay,
    service: form.service,
    events: REPLY_EVENTS,
    lines,
  };
}
