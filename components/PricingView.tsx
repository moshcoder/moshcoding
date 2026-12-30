import Nav from "./Nav";
import type { ClaimOffer } from "@/lib/claim-offer";

/** Where an ending is searched for and claimed; the Claim button there starts the checkout. */
export const CLAIM_PATH = "/pit";

/** The /pricing page body, given what a claim costs right now. Server-rendered. */
export default function PricingView({ offer }: { offer: ClaimOffer }) {
  return (
    <div id="site">
      <Nav />

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="dot" /> pricing
          </p>
          <h1 className="title">
            WHAT IT <span className="acid">COSTS</span>
          </h1>
          <p className="pit-lede">
            An account and a page for your domain are free. The one thing sold here is a Moshpit
            ending: your own top-level name, like <code>.eggs</code>.
          </p>
        </div>
      </section>

      <section className="pit-how" data-pricing="free">
        <p className="tag">// free</p>
        <ul className="pit-steps">
          <li>An account.</li>
          <li>A coming-soon page with an email waitlist for a domain you point at moshcoding.</li>
          <li>Checking whether an ending is available. No account needed.</li>
        </ul>
      </section>

      <section className="pit-how" data-pricing="claim" data-claim-state={offer.state}>
        <p className="tag">// a moshpit ending</p>
        {offer.state === "paid" && (
          <>
            <p className="pit-lede">
              <strong className="acid" data-price={offer.priceUsd}>{offer.label}</strong>{" "}
              once per ending.
            </p>
            <ul className="pit-steps">
              <li>
                First come, first served. Names that trade on someone else&apos;s trust (banks,
                brands, governments) are reserved and cannot be claimed.
              </li>
              <li>You need an account with an email address to claim.</li>
              <li>{`The ending is held for you for ${offer.holdMinutes} minutes while you pay.`}</li>
              <li>You pay on CoinPay&apos;s hosted checkout, with any coin offered there or PayPal.</li>
              <li>The ending is registered to your account when the payment confirms.</li>
              <li>
                If the ending went to someone else while your payment was confirming, we owe you a
                refund.
              </li>
            </ul>
          </>
        )}
        {offer.state === "free" && (
          <p className="pit-lede">
            Claiming an ending costs nothing on this server: no payment is set up, so a claim
            registers at once. First come, first served. You need an account to claim.
          </p>
        )}
        {offer.state === "unavailable" && (
          <p className="pit-lede">Claiming is temporarily unavailable.</p>
        )}
        {offer.state !== "unavailable" && (
          <p className="pit-lede" style={{ marginTop: 22 }}>
            <a className="btn btn-acid" href={CLAIM_PATH} data-pricing="buy">
              Find and claim an ending
            </a>
          </p>
        )}
      </section>
    </div>
  );
}
