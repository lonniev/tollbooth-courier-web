/** A service hint such as "schwab-operator" or "npub_ownership", as a short heading. */
export function serviceTitle(svc: string): string {
  return svc
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** First letters of the first two words, for the service mark. */
export function serviceMonogram(title: string): string {
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Host of a wss:// relay, for a compact chip. The full URL stays on the title. */
export function relayHost(relay: string): string {
  try {
    return new URL(relay).host || relay;
  } catch {
    return relay;
  }
}
