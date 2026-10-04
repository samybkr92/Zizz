/**
 * Meridian — shared platform configuration.
 * All monetary values are plain numbers; every wallet is denominated in its own currency.
 */

export const PORT = Number(process.env.PORT ?? 4000);

/** Sieve scrape API — optional integration, inert unless SIEVE_API_KEY is set. */
export const SIEVE_BASE_URL = (process.env.SIEVE_BASE_URL ?? "https://scrape.usesieve.com").replace(/\/+$/, "");
/** Run polling cadence: starts at MIN, backs off to MAX (runs take minutes). */
export const SIEVE_POLL_MIN_MS = 5_000;
export const SIEVE_POLL_MAX_MS = 30_000;

export const CURRENCIES = ["DZD", "EUR", "USD", "GBP", "CHF"] as const;
export type Currency = (typeof CURRENCIES)[number];

export interface CurrencyMeta {
  code: Currency;
  name: string;
  /** Long name used in copy, e.g. "US Dollar". */
  long: string;
  symbol: string;
  country: string; // emoji flag
  decimals: number;
  /** Decimals used when displaying *rates* against this currency as quote. */
  rateDecimals: number;
}

export const CURRENCY_META: Record<Currency, CurrencyMeta> = {
  DZD: { code: "DZD", name: "Algerian Dinar", long: "Algerian Dinar", symbol: "DA", country: "🇩🇿", decimals: 2, rateDecimals: 4 },
  EUR: { code: "EUR", name: "Euro", long: "Euro", symbol: "€", country: "🇪🇺", decimals: 2, rateDecimals: 5 },
  USD: { code: "USD", name: "US Dollar", long: "US Dollar", symbol: "$", country: "🇺🇸", decimals: 2, rateDecimals: 5 },
  GBP: { code: "GBP", name: "Pound Sterling", long: "Pound Sterling", symbol: "£", country: "🇬🇧", decimals: 2, rateDecimals: 5 },
  CHF: { code: "CHF", name: "Swiss Franc", long: "Swiss Franc", symbol: "Fr", country: "🇨🇭", decimals: 2, rateDecimals: 5 },
};

/** Chartable pairs, expressed as base/quote. */
export const CHART_PAIRS = [
  { base: "EUR", quote: "USD" },
  { base: "GBP", quote: "USD" },
  { base: "USD", quote: "CHF" },
  { base: "USD", quote: "DZD" },
  { base: "EUR", quote: "DZD" },
  { base: "GBP", quote: "DZD" },
  { base: "CHF", quote: "DZD" },
] as const satisfies ReadonlyArray<{ base: Currency; quote: Currency }>;

export type ChartPair = (typeof CHART_PAIRS)[number];
export type Timeframe = "1m" | "1h" | "1d";

export const TIMEFRAMES: Timeframe[] = ["1m", "1h", "1d"];
export const TF_MS: Record<Timeframe, number> = {
  "1m": 60_000,
  "1h": 3_600_000,
  "1d": 86_400_000,
};

/** Demo economics ------------------------------------------------------- */

/** Weekly exchange allowance, expressed in USD notional (buys + sells). */
export const WEEKLY_LIMIT_USD = 1_000;
/** Starting balance on the virtual DZD card at signup. */
export const STARTING_DZD = 100_000;
/** Execution spread applied on top of the mid rate (0.15%). */
export const SPREAD = 0.0015;

/** Market engine -------------------------------------------------------- */

export const TICK_MS = 2_000;

/** Starting (anchor) mid prices: USD per 1 unit of the currency. */
export const ANCHOR_PRICES: Record<Currency, number> = {
  USD: 1,
  EUR: 1.1625, // EUR/USD
  GBP: 1.341, // GBP/USD
  CHF: 1.124, // CHF in USD
  DZD: 1 / 134.85, // ~134.85 DZD per USD
};

/** Per-currency volatility multiplier (DZD is a managed float, so calmer). */
export const VOL_MULT: Record<Currency, number> = { USD: 0, EUR: 1, GBP: 1.1, CHF: 0.8, DZD: 0.5 };

export function isCurrency(v: unknown): v is Currency {
  return typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);
}
