// What claiming a Moshpit ending costs right now, for the public pricing page.
//
// Reads the same switches POST /api/moshpit/tlds reads, in the same order, so
// the page states what that route would actually do:
//   no payment key        -> the route registers the ending without charging
//   price cannot be read  -> the route answers 503, nothing can be claimed
//   otherwise             -> the route reserves the ending and starts a CoinPay
//                            checkout for claimPriceUsd()
import { payConfigured, claimPriceUsd, formatUsd, CLAIM_HOLD_MINUTES } from "./coinpay";

export type ClaimOffer =
  | { state: "paid"; priceUsd: string; label: string; holdMinutes: number }
  | { state: "free" }
  | { state: "unavailable" };

/** "10.00" -> "$10", "9.50" -> "$9.50": the same label /pit shows. */
export function priceLabel(priceUsd: string): string {
  return `$${priceUsd.replace(/\.00$/, "")}`;
}

export function claimOffer(
  deps: { payConfigured: () => boolean; claimPriceUsd: () => number } = { payConfigured, claimPriceUsd },
): ClaimOffer {
  if (!deps.payConfigured()) return { state: "free" };
  try {
    const priceUsd = formatUsd(deps.claimPriceUsd());
    return { state: "paid", priceUsd, label: priceLabel(priceUsd), holdMinutes: CLAIM_HOLD_MINUTES };
  } catch {
    return { state: "unavailable" };
  }
}
