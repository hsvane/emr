/** Pure helpers of the WhatsApp screens. */

/** Average seconds between two messages of a sender: the limit's spacing plus the mean jitter. */
export function intervalSeconds(sender: {
  rateMessages: number;
  rateSeconds: number;
  jitterMinS: number;
  jitterMaxS: number;
}): number {
  return (
    sender.rateSeconds / Math.max(1, sender.rateMessages) +
    (sender.jitterMinS + sender.jitterMaxS) / 2
  );
}

/** Names of the `{variables}` used by the given template bodies. */
export function usedVariables(bodies: readonly string[]): Set<string> {
  return new Set(
    bodies.flatMap((body) => [...body.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string)),
  );
}
