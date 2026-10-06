/**
 * Zizz — canonical currency table.
 *
 * Every rate in this file is a PARALLEL / STREET ("black market") valuation, never an
 * official central-bank peg. The canonical input is `unitsPerUsd`: how many units of the
 * currency one US dollar actually buys in cash on the street. For currencies with no
 * parallel market (freely floating or hard-pegged), the street rate and the interbank
 * rate coincide, so `unitsPerUsd` is simply the market rate and `parallel` is false.
 *
 * For currencies under capital controls the street rate diverges sharply from the official
 * one. Those carry `parallel: true` plus `officialUnitsPerUsd`, so the platform (and the
 * market desk assistant) can quote the real street price and show the premium over the bank
 * rate instead of pretending the peg is real.
 *
 * DZD is the platform's reference unit: the Square Port-Saïd cash rate of 228 DZD per USD.
 * Every DZD cross in the product is derived from this table, so there is exactly one place
 * to update when rates move.
 *
 * These are seeded reference values, not a live feed. `RATES_AS_OF` records the vintage.
 */

/** Square Port-Saïd cash rate: dinars per US dollar on the street. */
export const DZD_PER_USD_PARALLEL = 228.0;

/** Vintage of the seeded parallel rates in this file. */
export const RATES_AS_OF = '2026-10-01';

export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
  /** Minor-unit digits used for display and rounding. */
  decimals: number;
  /** Units of this currency per 1 USD, at the parallel/street rate. */
  unitsPerUsd: number;
  /** True when a parallel market exists that diverges from the official rate. */
  parallel: boolean;
  /** Official/bank units per USD, only where it diverges from the street. */
  officialUnitsPerUsd?: number;
}

/* code, name, symbol, decimals, unitsPerUsd, officialUnitsPerUsd (omit when equal) */
type Row = [string, string, string, number, number, number?];

const ROWS: Row[] = [
  /* ── Reference & hard currencies ─────────────────────────────────── */
  ['USD', 'US Dollar',            '$',    2, 1],
  ['EUR', 'Euro',                 '€', 2, 0.928717],
  ['GBP', 'Pound Sterling',       '£', 2, 0.786207],
  ['CHF', 'Swiss Franc',          'CHF',  2, 0.868571],
  ['JPY', 'Japanese Yen',         '¥', 0, 150.0],
  ['CAD', 'Canadian Dollar',      'CA$',  2, 1.355529],
  ['AUD', 'Australian Dollar',    'A$',   2, 1.540541],
  ['NZD', 'New Zealand Dollar',   'NZ$',  2, 1.688889],
  ['SGD', 'Singapore Dollar',     'S$',   2, 1.325581],
  ['HKD', 'Hong Kong Dollar',     'HK$',  2, 7.79],
  ['SEK', 'Swedish Krona',        'kr',   2, 10.555556],
  ['NOK', 'Norwegian Krone',      'kr',   2, 10.754717],
  ['DKK', 'Danish Krone',         'kr',   2, 6.930091],
  ['ISK', 'Icelandic Krona',      'kr',   0, 138.0],

  /* ── Algeria & the Maghreb ───────────────────────────────────────── */
  ['DZD', 'Algerian Dinar',       'DA',   2, DZD_PER_USD_PARALLEL, 134.5],
  ['MAD', 'Moroccan Dirham',      'MAD',  2, 10.0],
  ['TND', 'Tunisian Dinar',       'DT',   3, 3.102041],
  ['LYD', 'Libyan Dinar',         'LD',   3, 6.9, 4.85],
  ['EGP', 'Egyptian Pound',       'E£', 2, 48.51064],
  ['MRU', 'Mauritanian Ouguiya',  'UM',   2, 39.8],

  /* ── Gulf & Middle East ──────────────────────────────────────────── */
  ['AED', 'UAE Dirham',           'AED',  2, 3.671498],
  ['SAR', 'Saudi Riyal',          'SAR',  2, 3.75],
  ['QAR', 'Qatari Riyal',         'QAR',  2, 3.648],
  ['KWD', 'Kuwaiti Dinar',        'KD',   3, 0.307278],
  ['BHD', 'Bahraini Dinar',       'BD',   3, 0.37686],
  ['OMR', 'Omani Rial',           'OMR',  3, 0.385135],
  ['JOD', 'Jordanian Dinar',      'JD',   3, 0.71028],
  ['LBP', 'Lebanese Pound',       'L£', 2, 89500, 1507.5],
  ['SYP', 'Syrian Pound',         'S£', 2, 14500, 13000],
  ['IQD', 'Iraqi Dinar',          'IQD',  3, 1480, 1310],
  ['IRR', 'Iranian Rial',         'IRR',  2, 1050000, 42000],
  ['YER', 'Yemeni Rial',          'YER',  2, 2000, 530],
  ['TRY', 'Turkish Lira',         'TL',   2, 34.285714],

  /* ── Europe (non-euro) ───────────────────────────────────────────── */
  ['PLN', 'Polish Zloty',         'zł', 2, 3.965217],
  ['CZK', 'Czech Koruna',         'Kč', 2, 23.6],
  ['HUF', 'Hungarian Forint',     'Ft',   0, 385.0],
  ['RON', 'Romanian Leu',         'lei',  2, 4.62],
  ['BGN', 'Bulgarian Lev',        'lv',   2, 1.8169],
  ['RSD', 'Serbian Dinar',        'RSD',  2, 108.9],
  ['MKD', 'Macedonian Denar',     'den',  2, 57.2],
  ['BAM', 'Bosnia-Herzegovina Mark', 'KM', 2, 1.8169],
  ['ALL', 'Albanian Lek',         'L',    2, 92.0],
  ['MDL', 'Moldovan Leu',         'L',    2, 18.2],
  ['UAH', 'Ukrainian Hryvnia',    '₴', 2, 41.5],
  ['RUB', 'Russian Ruble',        '₽', 2, 98.0],
  ['BYN', 'Belarusian Ruble',     'Br',   2, 3.4, 3.27],
  ['GEL', 'Georgian Lari',        '₾', 2, 2.73],
  ['AMD', 'Armenian Dram',        '֏', 2, 388.0],
  ['AZN', 'Azerbaijani Manat',    '₼', 2, 1.7],

  /* ── Sub-Saharan Africa ──────────────────────────────────────────── */
  ['NGN', 'Nigerian Naira',       '₦', 2, 1620, 1550],
  ['GHS', 'Ghanaian Cedi',        'GH₵', 2, 15.5],
  ['XOF', 'West African CFA Franc', 'CFA', 0, 609.2],
  ['XAF', 'Central African CFA Franc', 'FCFA', 0, 609.2],
  ['GMD', 'Gambian Dalasi',       'D',    2, 71.0],
  ['GNF', 'Guinean Franc',        'FG',   0, 8600],
  ['SLE', 'Sierra Leonean Leone', 'Le',   2, 22.8],
  ['LRD', 'Liberian Dollar',      'L$',   2, 195.0],
  ['CVE', 'Cape Verdean Escudo',  '$',    2, 102.4],
  ['STN', 'Sao Tome Dobra',       'Db',   2, 22.7],
  ['KES', 'Kenyan Shilling',      'KSh',  2, 129.0],
  ['UGX', 'Ugandan Shilling',     'USh',  0, 3680],
  ['TZS', 'Tanzanian Shilling',   'TSh',  0, 2700],
  ['RWF', 'Rwandan Franc',        'FRw',  0, 1375],
  ['BIF', 'Burundian Franc',      'FBu',  0, 2950],
  ['ETB', 'Ethiopian Birr',       'Br',   2, 160.0, 127.0],
  ['ERN', 'Eritrean Nakfa',       'Nfk',  2, 15.0],
  ['DJF', 'Djiboutian Franc',     'Fdj',  0, 177.7],
  ['SOS', 'Somali Shilling',      'Sh',   2, 571.0],
  ['SDG', 'Sudanese Pound',       'SDG',  2, 2600, 601],
  ['SSP', 'South Sudanese Pound', 'SSP',  2, 4500, 1600],
  ['CDF', 'Congolese Franc',      'FC',   2, 2870],
  ['AOA', 'Angolan Kwanza',       'Kz',   2, 925.0],
  ['MZN', 'Mozambican Metical',   'MT',   2, 63.9],
  ['ZMW', 'Zambian Kwacha',       'ZK',   2, 27.5],
  ['MWK', 'Malawian Kwacha',      'MK',   2, 3000, 1751],
  ['ZWG', 'Zimbabwe Gold',        'ZiG',  2, 40.0, 26.0],
  ['ZAR', 'South African Rand',   'R',    2, 17.8125],
  ['BWP', 'Botswanan Pula',       'P',    2, 13.7],
  ['NAD', 'Namibian Dollar',      'N$',   2, 17.8125],
  ['SZL', 'Swazi Lilangeni',      'E',    2, 17.8125],
  ['LSL', 'Lesotho Loti',         'L',    2, 17.8125],
  ['MUR', 'Mauritian Rupee',      '₨', 2, 46.5],
  ['SCR', 'Seychellois Rupee',    '₨', 2, 14.3],
  ['MGA', 'Malagasy Ariary',      'Ar',   2, 4680],
  ['KMF', 'Comorian Franc',       'CF',   0, 457.0],

  /* ── Asia ────────────────────────────────────────────────────────── */
  ['CNY', 'Chinese Yuan',         '¥', 2, 7.238095],
  ['TWD', 'New Taiwan Dollar',    'NT$',  2, 32.6],
  ['KRW', 'South Korean Won',     '₩', 0, 1381.818],
  ['MOP', 'Macanese Pataca',      'MOP$', 2, 8.03],
  ['INR', 'Indian Rupee',         '₹', 2, 86.037736],
  ['PKR', 'Pakistani Rupee',      '₨', 2, 278.0],
  ['BDT', 'Bangladeshi Taka',     '৳', 2, 122.0],
  ['LKR', 'Sri Lankan Rupee',     '₨', 2, 295.0],
  ['NPR', 'Nepalese Rupee',       '₨', 2, 137.66],
  ['MVR', 'Maldivian Rufiyaa',    'Rf',   2, 15.4],
  ['AFN', 'Afghan Afghani',       '؋', 2, 70.0],
  ['MYR', 'Malaysian Ringgit',    'RM',   2, 4.384615],
  ['THB', 'Thai Baht',            '฿', 2, 34.3],
  ['IDR', 'Indonesian Rupiah',    'Rp',   0, 16200],
  ['PHP', 'Philippine Peso',      '₱', 2, 58.2],
  ['VND', 'Vietnamese Dong',      '₫', 0, 25400],
  ['LAK', 'Lao Kip',              '₭', 2, 21900],
  ['KHR', 'Cambodian Riel',       '៛', 2, 4060],
  ['MMK', 'Myanmar Kyat',         'K',    2, 4500, 2100],
  ['BND', 'Brunei Dollar',        'B$',   2, 1.325581],
  ['MNT', 'Mongolian Tugrik',     '₮', 2, 3430],
  ['KZT', 'Kazakhstani Tenge',    '₸', 2, 520.0],
  ['UZS', 'Uzbekistani Som',      'soʼm', 2, 12900],
  ['TJS', 'Tajikistani Somoni',   'SM',   2, 10.9],
  ['KGS', 'Kyrgystani Som',       'лв', 2, 87.0],
  ['TMT', 'Turkmenistani Manat',  'm',    2, 19.5, 3.5],

  /* ── Oceania ─────────────────────────────────────────────────────── */
  ['PGK', 'Papua New Guinean Kina', 'K',  2, 4.02],
  ['FJD', 'Fijian Dollar',        'FJ$',  2, 2.27],
  ['SBD', 'Solomon Islands Dollar', 'SI$', 2, 8.4],
  ['VUV', 'Vanuatu Vatu',         'VT',   0, 119.0],
  ['WST', 'Samoan Tala',          'WS$',  2, 2.78],
  ['TOP', 'Tongan Paanga',        'T$',   2, 2.39],

  /* ── Americas ────────────────────────────────────────────────────── */
  ['MXN', 'Mexican Peso',         'Mex$', 2, 20.357143],
  ['BRL', 'Brazilian Real',       'R$',   2, 5.922078],
  ['ARS', 'Argentine Peso',       'AR$',  2, 1250, 1050],
  ['CLP', 'Chilean Peso',         'CL$',  0, 975.0],
  ['COP', 'Colombian Peso',       'CO$',  2, 4300],
  ['PEN', 'Peruvian Sol',         'S/',   2, 3.77],
  ['UYU', 'Uruguayan Peso',       '$U',   2, 42.5],
  ['PYG', 'Paraguayan Guarani',   '₲', 0, 7850],
  ['BOB', 'Bolivian Boliviano',   'Bs',   2, 11.5, 6.91],
  ['VES', 'Venezuelan Bolivar',   'Bs.',  2, 55.0, 48.0],
  ['GYD', 'Guyanaese Dollar',     'G$',   2, 209.0],
  ['SRD', 'Surinamese Dollar',    'SR$',  2, 35.5],
  ['GTQ', 'Guatemalan Quetzal',   'Q',    2, 7.72],
  ['HNL', 'Honduran Lempira',     'L',    2, 25.4],
  ['NIO', 'Nicaraguan Cordoba',   'C$',   2, 36.8],
  ['CRC', 'Costa Rican Colon',    '₡', 2, 510.0],
  ['PAB', 'Panamanian Balboa',    'B/.',  2, 1],
  ['DOP', 'Dominican Peso',       'RD$',  2, 61.0],
  ['CUP', 'Cuban Peso',           '$MN',  2, 320.0, 24.0],
  ['HTG', 'Haitian Gourde',       'G',    2, 131.0],
  ['JMD', 'Jamaican Dollar',      'J$',   2, 157.0],
  ['TTD', 'Trinidad & Tobago Dollar', 'TT$', 2, 6.78],
  ['BBD', 'Barbadian Dollar',     'Bds$', 2, 2.0],
  ['BSD', 'Bahamian Dollar',      'B$',   2, 1],
  ['BZD', 'Belize Dollar',        'BZ$',  2, 2.0],
  ['XCD', 'East Caribbean Dollar', 'EC$', 2, 2.7],
  ['AWG', 'Aruban Florin',        'Afl.', 2, 1.79],
  ['ANG', 'Netherlands Antillean Guilder', 'NAf.', 2, 1.79],
  ['KYD', 'Cayman Islands Dollar', 'CI$', 2, 0.833],
  ['BMD', 'Bermudian Dollar',     'BD$',  2, 1],
];

export const CURRENCY_TABLE: Record<string, CurrencyInfo> = Object.fromEntries(
  ROWS.map(([code, name, symbol, decimals, unitsPerUsd, officialUnitsPerUsd]) => [
    code,
    {
      code,
      name,
      symbol,
      decimals,
      unitsPerUsd,
      parallel: officialUnitsPerUsd !== undefined,
      ...(officialUnitsPerUsd !== undefined ? { officialUnitsPerUsd } : {}),
    } satisfies CurrencyInfo,
  ]),
);

export const CURRENCY_CODES: string[] = ROWS.map(r => r[0]);

/**
 * The hard currencies every account gets a sub-wallet in, on top of the wallet
 * denominated in the holder's own country currency.
 */
export const MAJOR_CURRENCIES = [
  'EUR', 'USD', 'GBP', 'CHF', 'KWD', 'BHD', 'OMR', 'JOD',
  'CAD', 'AUD', 'SGD', 'JPY', 'AED', 'SAR', 'SEK', 'NOK', 'DKK', 'DZD',
] as const;

/** Pairs offered as charts, highest parallel-market interest first. */
export const CHART_PAIRS: ReadonlyArray<{ base: string; quote: string }> = [
  { base: 'EUR', quote: 'DZD' }, { base: 'USD', quote: 'DZD' },
  { base: 'GBP', quote: 'DZD' }, { base: 'CHF', quote: 'DZD' },
  { base: 'CAD', quote: 'DZD' }, { base: 'AED', quote: 'DZD' },
  { base: 'SAR', quote: 'DZD' }, { base: 'KWD', quote: 'DZD' },
  { base: 'TRY', quote: 'DZD' }, { base: 'MAD', quote: 'DZD' },
  { base: 'TND', quote: 'DZD' }, { base: 'EGP', quote: 'DZD' },
  { base: 'EUR', quote: 'USD' }, { base: 'GBP', quote: 'USD' },
  { base: 'USD', quote: 'CHF' }, { base: 'USD', quote: 'JPY' },
  { base: 'USD', quote: 'TRY' }, { base: 'EUR', quote: 'GBP' },
];

export function isCurrencyCode(v: unknown): v is string {
  return typeof v === 'string' && v.toUpperCase() in CURRENCY_TABLE;
}

export function currencyInfo(code: string): CurrencyInfo | undefined {
  return CURRENCY_TABLE[code?.toUpperCase?.() ?? ''];
}

/** USD value of one unit, at the parallel rate. */
export function usdPerUnit(code: string): number {
  const info = currencyInfo(code);
  return info ? 1 / info.unitsPerUsd : 0;
}

/** Street DZD per one unit of `code` — the headline "black market" number. */
export function dzdRate(code: string): number {
  return usdPerUnit(code) * DZD_PER_USD_PARALLEL;
}

/** Premium of the street rate over the official bank rate, in percent. */
export function parallelPremiumPct(code: string): number | null {
  const info = currencyInfo(code);
  if (!info?.officialUnitsPerUsd) return null;
  return (info.unitsPerUsd / info.officialUnitsPerUsd - 1) * 100;
}

/** Round to the currency's minor unit. */
export function roundToCurrency(amount: number, code: string): number {
  const d = currencyInfo(code)?.decimals ?? 2;
  const f = 10 ** d;
  return Math.round(amount * f) / f;
}
