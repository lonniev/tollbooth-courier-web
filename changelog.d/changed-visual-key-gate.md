- The courier greeting is a service card (name, mark, expiry countdown,
  relay as a chip) with short copy and large key actions: unlock with a
  passkey, fill from a password manager (request npub as the username,
  nsec as a current-password field), a bunker, or a Nostr extension.
  Keeping the key with a passkey is optional after a vault fill. A PRF
  failure is a short note, not a wall of red text. After unlock, the
  shared `CourierForm` draws an approval the way Pricing Studio does
  (trust banner, Remember-for chips, Confirm & reply), and the consent
  sheet still runs before anything is signed. Needs
  `@tollbooth-dpyc/web` 4.7.0.
