import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getPublicKey, generateSecretKey, nip19 } from "nostr-tools";
import { fetchRegistry, memberFor, parseRegistry, REGISTRY_URL, RegistryError } from "./registry.ts";

const sk = generateSecretKey();
const npub = nip19.npubEncode(getPublicKey(sk));
const row = { npub, role: "operator", status: "active", display_name: "  Schwab MCP ", services: [] };
const respond = (body: string, status = 200) => async () => new Response(body, { status });

describe("the DPYC registry", () => {
  it("reads the published shape ({ members }) and a bare list, trimming names", () => {
    const expected = [{ npub, role: "operator", status: "active", displayName: "Schwab MCP" }];
    assert.deepEqual(parseRegistry({ version: "1.1.0", members: [row] }), expected);
    assert.deepEqual(parseRegistry([row]), expected);
  });

  it("skips rows with no npub, and names a nameless member by its npub", () => {
    assert.deepEqual(parseRegistry([{ role: "operator" }, { npub }]), [{ npub, role: "member", status: "unknown", displayName: npub }]);
  });

  it("fails closed on any other shape", () => {
    assert.throws(() => parseRegistry({ version: "1" }), RegistryError);
    assert.throws(() => parseRegistry("members"), RegistryError);
  });

  it("finds a member by hex pubkey", () => {
    const members = parseRegistry([row]);
    assert.equal(memberFor(members, getPublicKey(sk))?.displayName, "Schwab MCP");
    assert.equal(memberFor(members, getPublicKey(generateSecretKey())), undefined);
  });

  it("asks the registry URL without credentials or referrer, and fails closed on network, status and JSON errors", async () => {
    const asked: [string, RequestInit | undefined][] = [];
    const members = await fetchRegistry(async (url, init) => { asked.push([url, init]); return new Response(JSON.stringify({ members: [row] })); });
    assert.equal(members.length, 1);
    assert.equal(asked[0][0], REGISTRY_URL);
    assert.deepEqual([asked[0][1]?.credentials, asked[0][1]?.referrerPolicy], ["omit", "no-referrer"]);
    await assert.rejects(fetchRegistry(async () => { throw new TypeError("Failed to fetch"); }), /could not be reached/);
    await assert.rejects(fetchRegistry(respond("{}", 503)), /answered 503/);
    await assert.rejects(fetchRegistry(respond("<html>")), /not JSON/);
  });
});
