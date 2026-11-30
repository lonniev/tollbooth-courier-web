import assert from "node:assert/strict";
import { it } from "node:test";
import { relayHost, serviceMonogram, serviceTitle } from "./words.ts";

it("turns a service hint into a short heading and a two-letter mark", () => {
  assert.equal(serviceTitle("schwab-operator"), "Schwab Operator");
  assert.equal(serviceTitle("npub_ownership"), "Npub Ownership");
  assert.equal(serviceTitle("ChipIn"), "ChipIn");
  assert.equal(serviceMonogram("Schwab Operator"), "SO");
  assert.equal(serviceMonogram("ChipIn"), "CH");
  assert.equal(serviceMonogram(""), "?");
});

it("shows only the relay host on the chip", () => {
  assert.equal(relayHost("wss://relay.example"), "relay.example");
  assert.equal(relayHost("wss://relay.example:443/"), "relay.example", "the default wss port is omitted");
  assert.equal(relayHost("wss://relay.example:444/"), "relay.example:444");
  assert.equal(relayHost("not a url"), "not a url");
});
