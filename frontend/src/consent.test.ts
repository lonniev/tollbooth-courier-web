import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nip19 } from "nostr-tools";
import { CourierFormError, openDm, readCourierRequest, secretKeySigner } from "@tollbooth-dpyc/web";
import { patronSk, wire } from "../fixtures/courier/requests.ts";
import { consentFor, REPLY_EVENTS } from "./consent.ts";

const operator = { npub: wire.operator_npub, role: "operator", status: "active", displayName: "Schwab MCP" };
const request = async () => readCourierRequest(await openDm(wire.gift_wrap, secretKeySigner(patronSk)), wire.patron_npub, wire.operator_npub);

describe("the consent sheet", () => {
  it("lists exactly what is sent, secrets by length only, and to whom, where and as what", async () => {
    const c = consentFor(await request(), operator, wire.operator_npub, { app_key: "AK-123", secret: "s3cr€t", account_label: "" });
    assert.deepEqual(c, {
      operator: "Schwab MCP", role: "operator", operatorNpub: wire.operator_npub,
      deliveryNpub: nip19.npubEncode(wire.sender_hex),
      relay: wire.relay, service: "schwab-operator", events: REPLY_EVENTS,
      lines: [
        { name: "app_key", label: "App key", secret: true, shown: "hidden (6 characters)" },
        { name: "secret", label: "Secret", secret: true, shown: "hidden (6 characters)" },
        { name: "nonce", label: "Request phrase", secret: false, shown: wire.nonce },
        { name: "rendezvous_relay", label: "Reply relay", secret: false, shown: wire.relay },
      ],
    });
    assert.ok(!JSON.stringify(c).includes("AK-123") && !JSON.stringify(c).includes("s3cr€t"), "no secret is echoed");
  });

  it("a filled optional field is listed in the clear; a missing required one stops the sheet", async () => {
    const c = consentFor(await request(), operator, wire.operator_npub, { app_key: "a", secret: "b", account_label: "Main" });
    assert.deepEqual(c.lines.find((l) => l.name === "account_label"), { name: "account_label", label: "account_label", secret: false, shown: "Main" });
    await assert.rejects(async () => consentFor(await request(), operator, wire.operator_npub, { app_key: "a" }), CourierFormError);
  });
});
