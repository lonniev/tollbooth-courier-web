/** "in 7 minutes", "2 minutes ago", "in 3 days": how far a Unix time is from now, for the expiry line. */
export function untilText(atSeconds: number, nowSeconds: number): string {
  const d = atSeconds - nowSeconds;
  const n = Math.max(1, Math.round(Math.abs(d) / 60));
  const span = n >= 2880 ? `${Math.round(n / 1440)} days` : n >= 120 ? `${Math.round(n / 60)} hours` : n === 1 ? "1 minute" : `${n} minutes`;
  return d >= 0 ? `in ${span}` : `${span} ago`;
}
