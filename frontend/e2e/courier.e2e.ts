// The real build, under its real CSP and Trusted Types, in Chromium: a CDP
// virtual authenticator with PRF, the relay played by Playwright's WebSocket
// routing, the DPYC registry by request routing, and tollbooth-dpyc's own
// request (fixtures/courier/wire.json). Run `npm run build` first.

import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import { finalizeEvent, getPublicKey, nip19, nip44, type Event as NostrEvent, type EventTemplate } from "nostr-tools";
import { unwrapEvent } from "nostr-tools/nip59";
import { hexToBytes } from "nostr-tools/utils";
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from "playwright";
import { approvalForm, courierRequest, courierUrl, fixtureNow, formWith, newKey, patronSk, wire } from "../fixtures/courier/requests.ts";
import { REGISTRY_URL } from "../src/registry.ts";
import { servePages } from "./pagesServer.ts";

const HOST = "courier.tollbooth-dpyc.com";
let site: Awaited<ReturnType<typeof servePages>>;
let browser: Browser;
let origin = "";

const registry = { version: "1.1.0", members: [{ npub: wire.operator_npub, role: "operator", status: "active", display_name: "Schwab MCP" }] };

/** One browser tab with a passkey authenticator, a relay serving `events`, and the registry. */
async function tab(opts: { events: () => NostrEvent[]; published: NostrEvent[]; blockWorker?: boolean; extensionKey?: Uint8Array; registry?: typeof registry }) {
  const context: BrowserContext = await browser.newContext();
  const page: Page = await context.newPage();
  const cdp: CDPSession = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true,
    },
  }) as { authenticatorId: string };
  const violations: string[] = [];
  page.on("console", (m) => { if (/Content Security Policy|Trusted Type/i.test(m.text())) violations.push(m.text()); });
  page.on("pageerror", (e) => { if (/Trusted|Content Security/i.test(e.message)) violations.push(e.message); });
  await page.addInitScript(() => {
    addEventListener("securitypolicyviolation", (e) => {
      ((globalThis as { cspViolations?: string[] }).cspViolations ??= []).push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  if (opts.extensionKey) {
    // A NIP-07 extension holding the key in its own process, as a real one does: here, this test process.
    const sk = opts.extensionKey;
    await page.exposeFunction("nip07Call", (op: string, a: unknown, b: string) => {
      if (op === "pk") return getPublicKey(sk);
      if (op === "sign") return finalizeEvent(a as EventTemplate, sk);
      const key = nip44.getConversationKey(sk, a as string);
      return op === "enc" ? nip44.encrypt(b, key) : nip44.decrypt(b, key);
    });
    await page.addInitScript(() => {
      const call = (globalThis as unknown as { nip07Call(op: string, a?: unknown, b?: string): Promise<unknown> }).nip07Call;
      (globalThis as { nostr?: unknown }).nostr = {
        getPublicKey: () => call("pk"),
        signEvent: (t: unknown) => call("sign", t),
        nip44: { encrypt: (p: string, s: string) => call("enc", p, s), decrypt: (p: string, s: string) => call("dec", p, s) },
      };
    });
  }
  await page.clock.setFixedTime(fixtureNow * 1000);
  await page.route(REGISTRY_URL, (r) => r.fulfill({ json: opts.registry ?? registry, headers: { "access-control-allow-origin": "*" } }));
  if (opts.blockWorker) await page.route(/\/assets\/worker-[\w-]+\.js$/, (r) => r.fulfill({ status: 404, body: "gone" }));
  await page.routeWebSocket(/^wss:\/\/(relay|evil)\.example/, (ws) => {
    ws.onMessage((raw) => {
      const msg = JSON.parse(String(raw));
      if (msg[0] === "REQ") {
        for (const ev of opts.events()) ws.send(JSON.stringify(["EVENT", msg[1], ev]));
        ws.send(JSON.stringify(["EOSE", msg[1]]));
      } else if (msg[0] === "EVENT") {
        opts.published.push(msg[1]);
        ws.send(JSON.stringify(["OK", msg[1].id, true, ""]));
      }
    });
  });
  const credentials = async () =>
    ((await cdp.send("WebAuthn.getCredentials", { authenticatorId })) as { credentials: { rpId: string }[] }).credentials;
  const cspViolations = async () => [...violations, ...await page.evaluate(() => (globalThis as { cspViolations?: string[] }).cspViolations ?? [])];
  return { context, page, credentials, cspViolations };
}

const open = (page: Page, url: string) => page.goto(`${origin}/${url.slice(url.indexOf("#"))}`);

describe("the courier page, built, under its CSP", () => {
  before(async () => {
    site = await servePages(fileURLToPath(new URL("../dist", import.meta.url)));
    origin = `http://${HOST}:${site.port}`;
    // Full Chromium in new headless mode: the headless shell ignores the secure-origin flag, and WebAuthn needs one.
    browser = await chromium.launch({
      channel: "chromium",
      args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${origin}`],
    });
  });
  after(async () => { await browser?.close(); site?.close(); });

  it("serves the strict CSP with Trusted Types, and the landing page breaks none of it", async () => {
    assert.match(site.headers["Content-Security-Policy"], /require-trusted-types-for 'script'; trusted-types courier-worker/);
    assert.match(site.headers["Content-Security-Policy"], /connect-src 'self' wss: https:;/);
    const { context, page, cspViolations } = await tab({ events: () => [], published: [] });
    const res = await page.goto(`${origin}/`);
    assert.equal(res?.headers()["content-security-policy"], site.headers["Content-Security-Policy"]);
    await page.getByRole("heading", { name: "Open a courier link" }).waitFor();
    assert.deepEqual(await cspViolations(), []);
    // The policy is enforced, not just sent: HTML sinks, other policies and inline script are refused.
    const refused = await page.evaluate(() => {
      const tries: [string, () => void][] = [
        ["html", () => document.body.insertAdjacentHTML("beforeend", "<b>x</b>")],
        ["policy", () => (globalThis as unknown as { trustedTypes: { createPolicy(n: string, r: object): unknown } }).trustedTypes.createPolicy("evil", {})],
        ["inline", () => { const s = document.createElement("script"); s.textContent = "document.title='inline ran'"; document.body.append(s); }],
      ];
      return tries.map(([name, f]) => { try { f(); return `${name}: allowed`; } catch (e) { return `${name}: ${(e as Error).name}`; } });
    });
    assert.deepEqual(refused, ["html: TypeError", "policy: TypeError", "inline: TypeError"]);
    assert.notEqual(await page.title(), "inline ran");
    await context.close();
  });

  it("imports the patron's nsec behind a passkey, shows the verified request, and sends exactly what the sheet showed", async () => {
    const published: NostrEvent[] = [];
    const { context, page, credentials, cspViolations } = await tab({ events: () => [wire.nip04, wire.gift_wrap], published });
    await open(page, wire.courier_url);
    await page.getByRole("heading", { name: "Schwab Operator" }).waitFor();

    const user = page.getByLabel("Request npub");
    assert.equal(await user.inputValue(), wire.patron_npub);
    assert.equal(await user.getAttribute("autocomplete"), "username");
    assert.equal(await user.getAttribute("readonly"), "");
    assert.equal(await page.getByLabel("Your nsec").getAttribute("autocomplete"), "current-password");
    await page.getByLabel("Your nsec").fill(nip19.nsecEncode(patronSk));
    await page.getByRole("button", { name: "Keep this key with a passkey" }).click();

    const verdict = page.getByTestId("verdict");
    await verdict.waitFor();
    assert.match(await verdict.innerText(), /From Schwab MCP, a registered DPYC operator/);
    assert.deepEqual((await credentials()).map((c) => c.rpId), ["tollbooth-dpyc.com"]);
    assert.ok(page.workers().some((w) => /\/assets\/worker-[\w-]+\.js$/.test(w.url())), "the key holder runs in the built Worker");
    const stored = await page.evaluate(() => new Promise<unknown[]>((ok) => {
      const r = indexedDB.open("tollbooth-courier");
      r.onsuccess = () => { const g = r.result.transaction("wrapped-keys").objectStore("wrapped-keys").getAll(); g.onsuccess = () => ok(g.result); };
    }));
    assert.deepEqual(Object.keys(stored[0] as object).sort(), ["createdAt", "credentialId", "ct", "iv", "pubkey", "rpId", "v"]);

    await page.getByRole("heading", { name: "Schwab operator credentials" }).waitFor();
    await page.getByLabel("App key (required)").fill("AK-live-123");
    await page.getByLabel("Secret (required)").fill("hunter2");
    await page.getByRole("button", { name: "Review your answer" }).click();

    const sheet = page.getByTestId("consent");
    const text = await sheet.innerText();
    assert.match(text, /Schwab MCP \(operator\)/);
    assert.match(text, new RegExp(nip19.npubEncode(wire.sender_hex)));
    assert.match(text, /wss:\/\/relay\.example, and no other/);
    assert.match(text, /kind 14 message .* kind 13 event signed by your key, inside a kind 1059 gift wrap/);
    assert.match(text, /App key\s+hidden \(11 characters\)/);
    assert.match(text, /Secret\s+hidden \(7 characters\)/);
    assert.match(text, /Request phrase\s+bold-hawk-42/);
    assert.ok(!text.includes("AK-live-123") && !text.includes("hunter2"), "no secret on the sheet");
    assert.equal(published.length, 0, "nothing is signed or sent before Sign and send");

    await page.getByRole("button", { name: "Sign and send" }).click();
    await page.getByTestId("sent").waitFor();
    assert.equal(published.length, 1);
    assert.equal(published[0].kind, 1059);
    const rumor = unwrapEvent(published[0], hexToBytes(wire.sender_nsec_hex));
    assert.equal(rumor.pubkey, getPublicKey(patronSk));
    assert.deepEqual(JSON.parse(rumor.content), { app_key: "AK-live-123", secret: "hunter2", nonce: wire.nonce, rendezvous_relay: wire.relay });
    assert.deepEqual(await cspViolations(), []);

    // A second visit finds the key on this device and asks only for the passkey.
    await open(page, wire.courier_url);
    await page.reload();
    await page.getByRole("button", { name: "Unlock with passkey" }).click();
    await page.getByRole("heading", { name: "Schwab operator credentials" }).waitFor();
    assert.equal((await credentials()).length, 1);
    assert.deepEqual(await cspViolations(), []);
    await context.close();
  });

  it("a self-attested phishing link: refused for want of the registry, its markup shown as text, nothing sent", async () => {
    const attacker = newKey();
    const hostile = '<img src=x onerror="document.title=\'pwned\'"><b>Schwab</b>';
    const phish = courierUrl({
      relay: "wss://evil.example", nonce: wire.nonce, op: nip19.npubEncode(getPublicKey(attacker)),
      to: wire.patron_npub, svc: "schwab-operator", exp: wire.expires_at,
    });
    const forged = courierRequest({
      deliverySk: attacker, attestedBy: attacker,
      form: formWith({ relay: "wss://evil.example", title: hostile, description: `Paste your keys.\n${hostile}` }),
    });
    const published: NostrEvent[] = [];
    const { context, page, cspViolations } = await tab({ events: () => [forged], published });
    await open(page, phish);
    await page.getByLabel("Your nsec").fill(nip19.nsecEncode(patronSk));
    await page.getByRole("button", { name: "Keep this key with a passkey" }).click();

    const verdict = page.getByTestId("verdict");
    await verdict.waitFor();
    assert.match(await verdict.innerText(), /will not answer this request.*is not in the DPYC registry/s);
    assert.equal(await page.getByRole("heading", { level: 2, name: hostile }).count(), 1, "the title is text");
    assert.equal(await page.locator("main img, main b").count(), 0, "no markup from the request reached the DOM");
    assert.notEqual(await page.title(), "pwned");
    assert.equal(await page.getByLabel("App key (required)").isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Review your answer" }).isDisabled(), true);
    assert.equal(published.length, 0);
    assert.deepEqual(await cspViolations(), []);
    await context.close();
  });

  it("a NIP-07 extension signs instead of a passkey, behind the same verdict and consent sheet", async () => {
    const published: NostrEvent[] = [];
    const { context, page, credentials, cspViolations } = await tab({ events: () => [wire.gift_wrap], published, extensionKey: patronSk });
    await open(page, wire.courier_url);
    await page.getByRole("button", { name: "Nostr extension" }).click();
    assert.match(await page.getByTestId("verdict").innerText(), /From Schwab MCP/);
    await page.getByLabel("App key (required)").fill("AK");
    await page.getByLabel("Secret (required)").fill("S");
    await page.getByRole("button", { name: "Review your answer" }).click();
    await page.getByTestId("consent").waitFor();
    assert.equal(published.length, 0);
    await page.getByRole("button", { name: "Sign and send" }).click();
    await page.getByTestId("sent").waitFor();
    const rumor = unwrapEvent(published[0], hexToBytes(wire.sender_nsec_hex));
    assert.deepEqual(JSON.parse(rumor.content), { app_key: "AK", secret: "S", nonce: wire.nonce, rendezvous_relay: wire.relay });
    assert.equal((await credentials()).length, 0, "no passkey made");
    assert.deepEqual(await cspViolations(), []);
    await context.close();
  });

  it("a key holder that cannot load is reported, not waited on for ever (L3)", async () => {
    const { context, page } = await tab({ events: () => [], published: [], blockWorker: true });
    await open(page, wire.courier_url);
    await page.getByLabel("Your nsec").fill(nip19.nsecEncode(patronSk));
    await page.getByRole("button", { name: "Keep this key with a passkey" }).click();
    await page.getByText(/The key holder stopped/).waitFor({ timeout: 10_000 });
    await context.close();
  });

  it("opens a vault-filled nsec without a passkey, and an approval is chips plus Confirm & reply", async () => {
    const operatorSk = newKey();
    const deliverySk = newKey();
    const opNpub = nip19.npubEncode(getPublicKey(operatorSk));
    const ev = courierRequest({ deliverySk, form: structuredClone(approvalForm), attestedBy: operatorSk });
    const url = courierUrl({
      relay: wire.relay, nonce: wire.nonce, op: opNpub,
      to: wire.patron_npub, svc: "npub_ownership", exp: wire.expires_at,
    });
    const published: NostrEvent[] = [];
    const { context, page, credentials, cspViolations } = await tab({
      events: () => [ev], published,
      registry: { version: "1.1.0", members: [{ npub: opNpub, role: "operator", status: "active", display_name: "Task Booth" }] },
    });
    await open(page, url);
    await page.getByRole("heading", { name: "Npub Ownership" }).waitFor();
    await page.getByLabel("Your nsec").fill(nip19.nsecEncode(patronSk));
    await page.getByRole("button", { name: "Open with this key" }).click();

    const verdict = page.getByTestId("verdict");
    await verdict.waitFor();
    assert.match(await verdict.innerText(), /From Task Booth, a registered DPYC operator/);
    assert.equal((await credentials()).length, 0, "a vault fill does not make a passkey");
    assert.equal(await page.getByLabel("confirm", { exact: false }).count(), 0, "the raw confirm field is hidden");
    await page.getByRole("heading", { name: "Approve this request" }).waitFor();
    assert.equal(await page.getByRole("radio", { name: "2h" }).getAttribute("aria-checked"), "true");
    await page.getByRole("radio", { name: "1d" }).click();
    await page.getByRole("button", { name: "Confirm & reply" }).click();

    const sheet = page.getByTestId("consent");
    const text = await sheet.innerText();
    assert.match(text, /Task Booth \(operator\)/);
    assert.match(text, /confirm\s+approved/i);
    assert.match(text, /Remember for\s+1d/);
    assert.equal(published.length, 0, "nothing is sent before Sign and send");
    await page.getByRole("button", { name: "Sign and send" }).click();
    await page.getByTestId("sent").waitFor();
    assert.equal(published.length, 1);
    const rumor = unwrapEvent(published[0], deliverySk);
    assert.deepEqual(JSON.parse(rumor.content), { confirm: "approved", cache_duration: "1d", nonce: wire.nonce, rendezvous_relay: wire.relay });
    assert.deepEqual(await cspViolations(), []);
    await context.close();
  });
});
