/**
 * Zizz — shared platform configuration.
 *
 * All monetary values are plain numbers; every wallet is denominated in its own currency.
 * Prices are derived from the parallel/street rates in `currencies.ts`, never from official
 * bank pegs, so there is one source of truth for every cross in the product.
 */
import {
  CURRENCY_CODES, CURRENCY_TABLE, CHART_PAIRS, MAJOR_CURRENCIES,
  DZD_PER_USD_PARALLEL, RATES_AS_OF,
  currencyInfo, dzdRate, isCurrencyCode, parallelPremiumPct, roundToCurrency, usdPerUnit,
  type CurrencyInfo,
} from './currencies.ts';

export const PORT = Number(process.env.PORT ?? 4000);

export const SIEVE_BASE_URL = (process.env.SIEVE_BASE_URL ?? 'https://scrape.usesieve.com').replace(/\/+$/, '');
export const SIEVE_POLL_MIN_MS = 5_000;
export const SIEVE_POLL_MAX_MS = 30_000;

export type Currency = string;

/** Every currency the platform can hold or quote. */
export const CURRENCIES: readonly Currency[] = CURRENCY_CODES;

export type CurrencyMeta = CurrencyInfo & {
  /** Street DZD per 1 unit. */
  dzd: number;
  /** Street premium over the official bank rate, percent; null when there is no gap. */
  premiumPct: number | null;
  /** Digits used when displaying a rate quoted in this currency. */
  rateDecimals: number;
};

export const CURRENCY_META: Record<Currency, CurrencyMeta> = Object.fromEntries(
  CURRENCY_CODES.map(code => {
    const info = CURRENCY_TABLE[code];
    return [code, {
      ...info,
      dzd: dzdRate(code),
      premiumPct: parallelPremiumPct(code),
      // Cheap units need more digits in a rate than expensive ones.
      rateDecimals: info.unitsPerUsd >= 1000 ? 6 : info.unitsPerUsd >= 10 ? 4 : 4,
    }];
  }),
);

export type Timeframe = '1m' | '1h' | '1d';
export const TIMEFRAMES: Timeframe[] = ['1m', '1h', '1d'];
export const TF_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '1h': 3_600_000,
  '1d': 86_400_000,
};

/* ── Demo economics ──────────────────────────────────────────────── */

export const WEEKLY_LIMIT_USD = 10_000;
export const STARTING_DZD = 100_000;
/** Parallel desks quote a tight two-way price; 0.10% each side. */
export const SPREAD = 0.001;

/* ── Market engine ───────────────────────────────────────────────── */

export const TICK_MS = 2_000;

/** Mid price in USD per 1 unit of each currency, from the parallel table. */
export const ANCHOR_PRICES: Record<Currency, number> = Object.fromEntries(
  CURRENCY_CODES.map(code => [code, usdPerUnit(code)]),
);

/** Currencies held at a hard administrative peg to the dollar. */
const PEGGED_TO_USD_LIST = [
  'AED', 'SAR', 'QAR', 'BHD', 'OMR', 'JOD', 'KWD', 'HKD', 'PAB', 'BSD', 'BMD',
  'BBD', 'BZD', 'XCD', 'AWG', 'ANG', 'KYD', 'ERN', 'DJF',
];
export const PEGGED_TO_USD = new Set(PEGGED_TO_USD_LIST);

/**
 * Per-currency tick volatility multiplier.
 * Hard pegs barely move; free floats move normally; currencies whose street rate has
 * broken away from an official peg move the most, because that is what parallel markets do.
 */
export const VOL_MULT: Record<Currency, number> = Object.fromEntries(
  CURRENCY_CODES.map(code => {
    const info = CURRENCY_TABLE[code];
    if (code === 'USD') return [code, 0.05];
    if (info.parallel) return [code, 1.4];
    if (PEGGED_TO_USD.has(code)) return [code, 0.08];
    return [code, 0.7];
  }),
);

export { CHART_PAIRS, MAJOR_CURRENCIES, DZD_PER_USD_PARALLEL, RATES_AS_OF, currencyInfo, dzdRate, isCurrencyCode, parallelPremiumPct, roundToCurrency, usdPerUnit };
export type ChartPair = { base: Currency; quote: Currency };

export function isCurrency(v: unknown): v is Currency {
  return isCurrencyCode(v);
}
