/**
 * Whether this page may send an answer to a courier request, and why not.
 *
 * Fail closed, in this order (SECURITY-REVIEW.md, H1 and M1):
 *   1. The request must carry a form (a NIP-04-only request is answered in a
 *      Nostr client).
 *   2. Its operator attestation must verify: signed, bound to the key that
 *      delivered it, to this patron and to this request's nonce.
 *   3. It must be signed by the operator the link names (`fromLinkedOperator`).
 *   4. That signer must be an active member of the DPYC registry.
 *   5. The service the operator signed must be the form's service.
 * Anything else is refused. The page never passes `allowUnverified`.
 * A link `svc` that differs from the request's service is only a warning:
 * the link is a hint.
 */

import { nip19 } from "nostr-tools";
import type { AttestationReason, CourierLink, CourierRequest } from "@tollbooth-dpyc/web";
import { memberFor, RegistryError, type Member } from "./registry.ts";

export type Trust =
  | { ok: true; operator: Member; operatorNpub: string; warnings: string[] }
  | { ok: false; reason: string; retry: boolean; warnings: string[] };

const ATTESTATION_PROBLEM: Record<Exclude<AttestationReason, "ok">, string> = {
  malformed: "Its operator attestation cannot be read.",
  bad_signature: "Its operator attestation's signature does not verify.",
  wrong_kind: "It carries something other than an operator attestation.",
  not_attestation: "It carries something other than an operator attestation.",
  sender_mismatch: "It was not delivered by the key its operator attested. Someone else may have sent it.",
  subject_mismatch: "Its operator attestation is for another patron.",
  challenge_mismatch: "Its operator attestation is for another request.",
};

export async function judgeRequest(
  request: CourierRequest,
  link: CourierLink,
  registry: () => Promise<Member[]>,
): Promise<Trust> {
  const warnings: string[] = [];
  const refuse = (reason: string, retry = false): Trust => ({ ok: false, reason, retry, warnings });
  const form = request.form;
  if (!form) return refuse("This request has no form this page can answer. Answer it in your Nostr client.");
  if (form.service !== link.service) {
    warnings.push(`The link says the service is "${link.service}", but the request is for "${form.service}".`);
  }
  const att = request.attestation;
  if (!att) return refuse("It carries no operator attestation, so nothing proves who sent it.");
  if (!att.valid) return refuse(ATTESTATION_PROBLEM[att.reason as Exclude<AttestationReason, "ok">]);
  if (!request.fromLinkedOperator || !att.operatorPubkeyHex) {
    return refuse("It was attested by a different operator than the one this link names.");
  }
  if (att.service !== undefined && att.service !== form.service) {
    return refuse(`The operator attested service "${att.service}", but the form asks for "${form.service}".`);
  }
  let members: Member[];
  try {
    members = await registry();
  } catch (e) {
    if (e instanceof RegistryError) return refuse(`${e.message} The operator cannot be checked, so nothing is sent.`, true);
    throw e;
  }
  const operatorNpub = nip19.npubEncode(att.operatorPubkeyHex);
  const member = memberFor(members, att.operatorPubkeyHex);
  if (!member) return refuse(`The operator ${operatorNpub} is not in the DPYC registry.`);
  if (member.status !== "active") {
    return refuse(`The operator "${member.displayName}" is in the DPYC registry but not active (${member.status}).`);
  }
  return { ok: true, operator: member, operatorNpub, warnings };
}
