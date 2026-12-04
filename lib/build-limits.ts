import { createRateLimiter } from "@/lib/dns/ratelimit";

/** About 10 an hour per CoinPay sub, each: starting builds and verifying them. */
export const submitLimiter = createRateLimiter({ qps: 10 / 3600, burst: 10, maxClients: 20_000 });
export const verifyLimiter = createRateLimiter({ qps: 10 / 3600, burst: 10, maxClients: 20_000 });
/** Per caller address: 5 reports an hour, and 30 vote calls an hour (the 3-a-day rule is in the database). */
export const reportLimiter = createRateLimiter({ qps: 5 / 3600, burst: 5, maxClients: 20_000 });
export const voteLimiter = createRateLimiter({ qps: 30 / 3600, burst: 30, maxClients: 50_000 });
