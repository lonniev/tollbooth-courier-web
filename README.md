# tollbooth-courier-web

Secure Courier in the browser, served at **courier.tollbooth-dpyc.com**.

A [Tollbooth DPYC](https://github.com/lonniev/tollbooth-dpyc) operator sometimes
needs something from a patron, such as a credential or an approval. It sends
the request as an encrypted Nostr DM over Secure Courier. A patron with a full
Nostr client (Pricing Studio, Amber, Clave, a NIP-07 extension) answers it
there. This page is for everyone else, including patrons talking to an AI
assistant (Claude, Grok, ChatGPT and others) who would otherwise have to
build raw Nostr events by hand.

The operator's `open_channel` result carries a `courier_url`. The assistant
gives the patron that link; the patron opens it, reads the request from the
stated relay, and answers it here. The nsec never passes through the chat.

`courier_url` is optional. Full Nostr clients keep replying exactly as before.

## What the page does

1. **Reads the link.** `parseCourierLink` reads the fragment's hints:
   `v`, `relay`, `nonce`, `op`, `to`, `svc` and `exp`. The page shows a
   service card: the service name and mark, an expiry countdown, and the
   relay as a chip. These remain hints; the page checks them against the
   request itself.
2. **Opens the patron's key.** The actions are shown equally:
   - **Unlock with passkey**, when this device already keeps that key.
   - **Fill from a password manager.** A visible request-npub field
     (`autocomplete="username"`, read-only) and the nsec as
     `type="password"` `autocomplete="current-password"`. That opens the
     request at once; "Keep this key with a passkey" is optional afterwards.
   - **Use a bunker** (NIP-46: a `bunker://` link or any resolvable NIP-05
     name).
   - **Nostr extension** (NIP-07), when one that can encrypt NIP-44 is
     present.

   A new key can still be generated; its nsec is shown once. There is no
   recovery export and no relay copy. If enrolment finds no PRF, the page
   says so briefly and points at the vault or a bunker.
3. **Finds the request.** `findCourierRequest` looks on the link's relay. If a
   stranger's DM carries the same nonce, the request the operator attested
   wins. Anything past its NIP-40 expiry is skipped.
4. **Decides whether it may answer** (`src/trust.ts`), failing closed. It
   refuses unless all of these hold:
   - the request carries a form;
   - its operator attestation verifies;
   - it was attested by the operator the link names;
   - that operator is an **active member of the
     [DPYC registry](https://github.com/lonniev/dpyc-community)**. The page
     shows its registered name.
   - the attested service matches the form's service.

   It never passes `allowUnverified`. A refused request is shown as text
   only, with its inputs disabled.
5. **Draws the form, then asks before signing.** After unlock,
   `CourierForm` from `@tollbooth-dpyc/web/react` draws the request. An
   approval (such as `npub_ownership`) hides the raw confirm field, shows
   choice fields as chips, fills empty non-choice values with "approved",
   and offers **Confirm & reply**. A credentials form stays a field list.
   The consent sheet (`src/consent.ts`) still lists every value sent
   (secrets by length only), the operator, the one-time key it is encrypted
   to, the one relay, and the Nostr event kinds (14 inside 13 inside 1059).
   Nothing is signed until the patron presses **Sign and send**. A passkey
   key is locked right after, and on `pagehide`.

All Nostr and courier logic is
[`@tollbooth-dpyc/web`](https://github.com/lonniev/tollbooth-web) 4.7.0. This
repo adds the screens, the registry check, the consent sheet and the hardening
below. The security review behind it is `SECURITY-REVIEW.md` in tollbooth-web.
Until 4.7.0 is on npm, `frontend/scripts/install-deps.sh` packs
[tollbooth-web#151](https://github.com/lonniev/tollbooth-web/pull/151) and
installs that tarball (CI does the same). After publish, pin 4.7.0 in the
lockfile and return to `npm ci`.

## Hardening

- **CSP with Trusted Types** (`frontend/public/_headers`):
  `default-src 'none'`; scripts, styles and the Worker only from this origin;
  `connect-src 'self' wss: https:`; `require-trusted-types-for 'script'`.
  - `wss:` is for relays, which come from the link and the form.
  - `https:` is for NIP-05 bunker names (any domain's
    `/.well-known/nostr.json`) and the registry on `raw.githubusercontent.com`.
  - The only Trusted Types policy, `courier-worker`, accepts nothing but this
    build's own `/assets/*.js` Worker (`src/workerUrl.ts`).
  - `upgrade-insecure-requests` is left out on purpose: the site is HTTPS-only,
    every asset is same-origin, relays must be `wss://`, and the directive
    would stop the e2e test from serving the real build.
- **Text only.** Nothing from a DM, form or attestation reaches the DOM except
  as React text. Trusted Types would refuse an HTML sink anyway.
- **L2.** Before making a passkey, the page asks the browser whether it has
  WebAuthn PRF. If enrolment fails after the passkey exists, the page reports
  it with `PublicKeyCredential.signalUnknownCredential`, so the passkey manager
  does not offer a useless passkey again.
- **L3.** If the key-holder Worker fails to load or crashes, every call fails
  with a message instead of hanging (`src/keyChannel.ts`).
- **Pinned.** `nostr-tools`, `@tollbooth-dpyc/web` and React are pinned
  exactly, with a lockfile. The build is reproducible, and CI checks that.

## Develop

```sh
cd frontend
./scripts/install-deps.sh   # or `npm ci` once 4.7.0 is on npm
npm run dev        # Vite dev server (no CSP; `npm run build` is the real thing)
npm test           # unit tests (node --test)
npm run build      # tests, typecheck, Vite build into dist/
npx playwright install chromium
npm run test:e2e   # the built dist/ under its _headers, in Chromium
```

The e2e tests serve `dist/` the way Pages does, with `_headers`, at
`courier.tollbooth-dpyc.com` mapped to localhost. They play the relay with
Playwright's WebSocket routing and the registry with request routing, and use a
CDP virtual authenticator with PRF. They run on tollbooth-dpyc's own request
(`frontend/fixtures/courier/`). Covered:
- passkey enrolment, unlock, consent and a send that decrypts to exactly the
  reply;
- a vault-filled nsec (no passkey) answering an approval as chips and
  Confirm & reply, then the consent sheet;
- a self-attested phishing link with HTML in its form, refused and shown as
  text;
- a NIP-07 extension;
- a Worker that fails to load;
- Trusted Types actually enforced.

## Design decisions

- **Static page, no new MCP.** A Cloudflare Pages site that talks only to
  Nostr relays. The operator's MCP stays as it is.
- **Link hints in the fragment only.** `#v=1&relay=…&nonce=…&op=…&to=…&svc=…&exp=…`.
  The fragment never reaches a server, and it never carries secrets or form
  values.
- **Key in the browser by default.** A random nsec wrapped with AES-GCM under
  a key derived (HKDF-SHA256, salt `tollbooth-courier/kek/v1`) from a WebAuthn
  PRF passkey. rpId `tollbooth-dpyc.com`, discoverable credential, user
  verification required. The decrypted key lives only in a Web Worker, is wiped
  after use, and stays unlocked only briefly.
- **Device-only.** The wrapped key is stored in IndexedDB on this device. It is
  not published to relays and there is no recovery export. Onboarding imports
  an existing nsec, or generates one and shows it once.
- **Other signers welcome.** A NIP-07 extension or a NIP-46 bunker (Amber,
  Clave, Pricing Studio) can be used instead of the passkey.
- **No NIP-05 registry.** Any resolvable alias is accepted.

## Hosting

Cloudflare Pages project `tollbooth-courier-web` (Direct Upload), at
courier.tollbooth-dpyc.com. A push to `main` that touches `frontend/` runs
`.github/workflows/deploy-frontend.yml`, the fleet's shared
`dpyc-community` deploy: `npm ci` and `npm run build` in `frontend/`, then
`wrangler pages deploy dist`. It needs the repo secrets `CLOUDFLARE_API_TOKEN`
and `CLOUDFLARE_ACCOUNT_ID`, as every DPYC front end does.

Only `main` deploys; pull requests get CI but no Pages preview.

## License

Apache-2.0, see [LICENSE](LICENSE).
