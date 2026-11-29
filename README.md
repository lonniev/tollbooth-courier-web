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

## Status

No app code yet. The signers, DM unwrap and courier form model are being
built in [`@tollbooth-dpyc/web`](https://github.com/lonniev/tollbooth-web)
(P1). A security review (P1.5) comes before this page (P2) handles any real
key.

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

There is no bundler yet; the build copies `frontend/public/` to `dist/`.
`frontend/public/_headers` sets a strict Content-Security-Policy
(`default-src 'self'`, no third-party scripts, no framing); the app will widen
`connect-src` only to the relays it reads from.

## License

Apache-2.0, see [LICENSE](LICENSE).
