import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

import PricingPage, { dynamic } from "../app/pricing/page.tsx";
import PricingView, { CLAIM_PATH } from "../components/PricingView.tsx";
import { claimOffer, priceLabel } from "../lib/claim-offer.ts";
import { claimPriceUsd, formatUsd, payConfigured, CLAIM_PRICE_USD, CLAIM_HOLD_MINUTES } from "../lib/coinpay.ts";
import { sitemapXml } from "../lib/sitemap.ts";
import Nav from "../components/Nav.tsx";

/** The page body as the server sends it (renderToString keeps React's text separators). */
const html = (offer) => renderToString(createElement(PricingView, { offer }));

/** The offer when payment is switched on, with the price the checkout charges. */
const paidOffer = () => claimOffer({ payConfigured: () => true, claimPriceUsd });

test("with payment on, the offer is the price the claim checkout charges", () => {
  const offer = paidOffer();
  // POST /api/moshpit/tlds charges claimPriceUsd() and stores formatUsd(price) on the claim.
  assert.deepEqual(offer, {
    state: "paid",
    priceUsd: formatUsd(claimPriceUsd(CLAIM_PRICE_USD)),
    label: "$10",
    holdMinutes: CLAIM_HOLD_MINUTES,
  });
  assert.equal(offer.priceUsd, "10.00");
  assert.equal(priceLabel("9.50"), "$9.50");
  assert.equal(priceLabel("25.00"), "$25");
});

test("the offer follows the configured price, not a number typed into the page", () => {
  const offer = claimOffer({ payConfigured: () => true, claimPriceUsd: () => claimPriceUsd("25") });
  assert.equal(offer.label, "$25");
  const page = html(offer);
  assert.match(page, /data-price="25\.00"[^>]*>\$25<\/strong>/);
  assert.doesNotMatch(page, /\$10/);
});

test("/pricing shows the price, what is free and a button into the claim flow", () => {
  const page = html(paidOffer());
  assert.match(page, /data-claim-state="paid"/);
  assert.match(page, /data-price="10\.00"[^>]*>\$10<\/strong>/);
  assert.match(page, /once per ending\./);
  assert.match(page, /\/\/ free/);
  assert.match(page, /An account\./);
  assert.match(page, /A coming-soon page with an email waitlist for a domain you point at moshcoding\./);
  assert.match(page, /Checking whether an ending is available\. No account needed\./);
  assert.match(page, new RegExp(`The ending is held for you for ${CLAIM_HOLD_MINUTES} minutes while you pay\\.`));
  assert.equal(CLAIM_PATH, "/pit");
  assert.match(page, /<a class="btn btn-acid" href="\/pit" data-pricing="buy">Find and claim an ending<\/a>/);
});

test("without a payment key the page says claiming is free and shows no price", () => {
  // The test run has no COINPAY_API_KEY, which is the case POST /api/moshpit/tlds registers for free.
  assert.equal(payConfigured(), false);
  assert.deepEqual(claimOffer(), { state: "free" });
  const page = renderToString(createElement(PricingPage));
  assert.match(page, /data-claim-state="free"/);
  assert.match(page, /Claiming an ending costs nothing on this server/);
  assert.doesNotMatch(page, /data-price=/);
  assert.doesNotMatch(page, /\$\d/);
  assert.match(page, /href="\/pit" data-pricing="buy"/);
});

test("a price that cannot be charged shows no price and no button", () => {
  const offer = claimOffer({ payConfigured: () => true, claimPriceUsd: () => claimPriceUsd("free") });
  assert.deepEqual(offer, { state: "unavailable" });
  const page = html(offer);
  assert.match(page, /Claiming is temporarily unavailable\./);
  assert.doesNotMatch(page, /data-price=/);
  assert.doesNotMatch(page, /data-pricing="buy"/);
  assert.doesNotMatch(page, /\$\d/);
});

test("the page is rendered per request and has no em dashes", () => {
  assert.equal(dynamic, "force-dynamic");
  for (const offer of [paidOffer(), { state: "free" }, { state: "unavailable" }]) {
    assert.doesNotMatch(html(offer), /\u2014/);
  }
});

test("the nav and the sitemap link to /pricing", () => {
  assert.match(renderToString(createElement(Nav)), /<a href="\/pricing">Pricing<\/a>/);
  assert.match(sitemapXml("moshcoding.com", "moshcoding.com"), /<loc>https:\/\/moshcoding\.com\/pricing<\/loc>/);
  // A parked domain has no pricing page of its own.
  assert.doesNotMatch(sitemapXml("moshcoders.com", "moshcoding.com"), /pricing/);
});
