// Courier requests for the tests: tollbooth-dpyc's own (wire.json), and ones a
// stranger can build with nostr-tools alone, the way an attacker would.

import { readFileSync } from "node:fs";
import { finalizeEvent, generateSecretKey, getPublicKey, nip19, type Event as NostrEvent } from "nostr-tools";
import { createRumor, createSeal, createWrap } from "nostr-tools/nip59";
import { hexToBytes } from "nostr-tools/utils";

const read = (name: string) => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));

export const wire = read("wire.json");
export const credentialForm = read("credential_form.json");
export const approvalForm = read("approval.json");
export const patronSk = hexToBytes(wire.patron_nsec_hex as string);
export const patronHex = getPublicKey(patronSk);
/** A time inside the fixture request's NIP-40 window. */
export const fixtureNow = Number((wire.gift_wrap.tags as string[][]).find((t) => t[0] === "expiration")![1]) - 60;

/** The link tollbooth-dpyc's `courier_url` builds, for any fields. */
export function courierUrl(f: { relay: string; nonce: string; op: string; to: string; svc: string; exp: number }): string {
  const q = new URLSearchParams({ v: "1", relay: f.relay, nonce: f.nonce, op: f.op, to: f.to, svc: f.svc, exp: String(f.exp) });
  return `https://courier.tollbooth-dpyc.com/#${q.toString()}`;
}

/** A provenance attestation as `create_provenance_attestation` signs it. */
export function attestation(operatorSk: Uint8Array, f: { senderHex: string; subjectNpub: string; service: string; challenge: string }): string {
  return JSON.stringify(finalizeEvent({
    kind: 27235, created_at: Math.floor(Date.now() / 1000), content: "",
    tags: [["u", "npub_proof_request"], ["sender", f.senderHex], ["subject", f.subjectNpub], ["service", f.service], ["challenge", f.challenge]],
  }, operatorSk));
}

/**
 * A NIP-17 courier request to the fixture patron, delivered by `deliverySk`,
 * carrying `form` and, when given, an attestation signed by `attestedBy`.
 */
export function courierRequest(opts: {
  deliverySk: Uint8Array;
  form: Record<string, unknown>;
  attestedBy?: Uint8Array;
  attestedService?: string;
  copiedAttestation?: string;
  text?: string;
  createdAt?: number;
}): NostrEvent {
  const props = opts.form.properties as Record<string, { const?: string }>;
  const nonce = props.nonce.const!;
  const tags: string[][] = [["p", patronHex], ["form", JSON.stringify(opts.form)]];
  if (opts.copiedAttestation) tags.push(["attestation", opts.copiedAttestation]);
  if (opts.attestedBy) {
    tags.push(["attestation", attestation(opts.attestedBy, {
      senderHex: getPublicKey(opts.deliverySk), subjectNpub: nip19.npubEncode(patronHex),
      service: opts.attestedService ?? (opts.form["x-service"] as string), challenge: nonce,
    })]);
  }
  const rumor = createRumor({ kind: 14, created_at: opts.createdAt ?? fixtureNow, content: opts.text ?? "A courier request.", tags }, opts.deliverySk);
  return createWrap(createSeal(rumor, opts.deliverySk, patronHex), patronHex);
}

/** The fixture form with another rendezvous relay, title, description or service. */
export function formWith(change: { relay?: string; title?: string; description?: string; service?: string }): Record<string, unknown> {
  const form = structuredClone(wire.form) as Record<string, any>;
  if (change.relay) form.properties.rendezvous_relay.const = change.relay;
  if (change.title !== undefined) form.title = change.title;
  if (change.description !== undefined) form.description = change.description;
  if (change.service) form["x-service"] = change.service;
  return form;
}

export const newKey = () => generateSecretKey();
