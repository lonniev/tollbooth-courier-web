# Secure Courier fixtures

`wire.json`, `credential_form.json` and `approval.json` are copied verbatim
from [tollbooth-web](https://github.com/lonniev/tollbooth-web)
`fixtures/courier/` at `3914f3e`, which generated them with tollbooth-dpyc's own
builders (`generate_wire.py`): a real NIP-17 gift wrap carrying the `form` and
`attestation` rumor tags, its NIP-04 twin, and a `courier_url` link. Copy them
again from tollbooth-web `main` when that contract changes.

The keys in `wire.json` are throwaway test keys. They protect nothing and must
never be used for anything else.

`requests.ts` builds the requests a stranger could send (forged, copied or
self-attested), with nostr-tools only, for the trust and e2e tests.
