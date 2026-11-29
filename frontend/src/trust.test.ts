// judgeRequest against tollbooth-dpyc's real request, and against the requests a stranger can send.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getPublicKey, nip19 } from "nostr-tools";
import { findCourierRequest, openDm, parseCourierLink, readCourierRequest, secretKeySigner } from "@tollbooth-dpyc/web";
import { courierRequest, courierUrl, fixtureNow, formWith, newKey, patronSk, wire } from "../fixtures/courier/requests.ts";
import { RegistryError, type Member } from "./registry.ts";
import { judgeRequest } from "./trust.ts";

const patron = secretKeySigner(patronSk);
const link = parseCourierLink(wire.courier_url);
const member = (npub: string, status = "active"): Member => ({ npub, role: "operator", status, displayName: "Schwab MCP" });
const registryOf = (...members: Member[]) => async () => members;
const genuine = async () => readCourierRequest(await openDm(wire.gift_wrap, patron), wire.patron_npub, wire.operator_npub);
const find = (l: typeof link, events: unknown[]) =>
  findCourierRequest({ link: l, signer: patron, now: fixtureNow, query: async () => events as never });

describe("the operator's own request", () => {
  it("is answerable when its attesting operator is an active registry member, under the registered name", async () => {
    const trust = await judgeRequest(await genuine(), link, registryOf(member(wire.operator_npub)));
    assert.deepEqual(trust, { ok: true, operator: member(wire.operator_npub), operatorNpub: wire.operator_npub, warnings: [] });
  });

  it("is refused when the operator is not in the registry, or not active", async () => {
    const absent = await judgeRequest(await genuine(), link, registryOf(member(nip19.npubEncode(getPublicKey(newKey())))));
    assert.equal(absent.ok, false);
    assert.match(!absent.ok ? absent.reason : "", /is not in the DPYC registry/);
    const inactive = await judgeRequest(await genuine(), link, registryOf(member(wire.operator_npub, "inactive")));
    assert.match(!inactive.ok ? inactive.reason : "", /not active \(inactive\)/);
  });

  it("is refused, retryably, when the registry cannot be read: fail closed", async () => {
    const trust = await judgeRequest(await genuine(), link, async () => { throw new RegistryError("The DPYC registry could not be reached."); });
    assert.deepEqual([trust.ok, !trust.ok && trust.retry], [false, true]);
  });

  it("warns, without refusing, when the link names another service", async () => {
    const trust = await judgeRequest(await genuine(), { ...link, service: "goodearth" }, registryOf(member(wire.operator_npub)));
    assert.equal(trust.ok, true);
    assert.deepEqual(trust.warnings, ['The link says the service is "goodearth", but the request is for "schwab-operator".']);
  });

  it("its NIP-04 twin has no form, so the page sends nothing", async () => {
    const twin = readCourierRequest(await openDm(wire.nip04, patron), wire.patron_npub, wire.operator_npub);
    const trust = await judgeRequest(twin, link, registryOf(member(wire.operator_npub)));
    assert.match(!trust.ok ? trust.reason : "", /no form/);
  });
});

describe("a stranger's request carrying the shared nonce", () => {
  const stranger = newKey();
  const evilForm = formWith({ relay: "wss://evil.example" });

  it("with the genuine attestation copied in: refused as not delivered by the attested key", async () => {
    const att = (await openDm(wire.gift_wrap, patron)).tags.find((t) => t[0] === "attestation")![1];
    const req = (await find(link, [courierRequest({ deliverySk: stranger, form: evilForm, copiedAttestation: att })]))!;
    const trust = await judgeRequest(req, link, registryOf(member(wire.operator_npub)));
    assert.match(!trust.ok ? trust.reason : "", /not delivered by the key its operator attested/);
  });

  it("with no attestation: refused", async () => {
    const req = (await find(link, [courierRequest({ deliverySk: stranger, form: evilForm })]))!;
    const trust = await judgeRequest(req, link, registryOf(member(wire.operator_npub)));
    assert.match(!trust.ok ? trust.reason : "", /no operator attestation/);
  });

  it("attested by a registered operator other than the link's: refused", async () => {
    const other = newKey();
    const req = (await find(link, [courierRequest({ deliverySk: stranger, form: evilForm, attestedBy: other })]))!;
    const trust = await judgeRequest(req, link, registryOf(member(wire.operator_npub), member(nip19.npubEncode(getPublicKey(other)))));
    assert.match(!trust.ok ? trust.reason : "", /different operator than the one this link names/);
  });

  it("self-attested, with a link naming the stranger as operator: everything verifies but the registry (M1)", async () => {
    const op = newKey();
    const phish = parseCourierLink(courierUrl({
      relay: wire.relay, nonce: wire.nonce, op: nip19.npubEncode(getPublicKey(op)), to: wire.patron_npub, svc: "schwab-operator", exp: wire.expires_at,
    }));
    const req = (await find(phish, [courierRequest({ deliverySk: stranger, form: evilForm, attestedBy: op })]))!;
    assert.equal(req.fromLinkedOperator, true, "the SDK alone would call this verified");
    const trust = await judgeRequest(req, phish, registryOf(member(wire.operator_npub)));
    assert.match(!trust.ok ? trust.reason : "", /is not in the DPYC registry/);
  });

  it("a registered operator's attestation for another service than its form asks for: refused", async () => {
    const op = newKey();
    const opNpub = nip19.npubEncode(getPublicKey(op));
    const l = { ...link, operatorNpub: opNpub };
    const req = (await find(l, [courierRequest({ deliverySk: stranger, form: evilForm, attestedBy: op, attestedService: "goodearth" })]))!;
    const trust = await judgeRequest(req, l, registryOf(member(opNpub)));
    assert.match(!trust.ok ? trust.reason : "", /attested service "goodearth", but the form asks for "schwab-operator"/);
  });
});
