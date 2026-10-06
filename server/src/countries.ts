/**
 * Zizz — country registry.
 *
 * Every sovereign country is selectable at registration EXCEPT Israel, which is excluded
 * platform-wide. Each country maps to the currency its residents actually hold, and the
 * starting credit is the parallel-market equivalent of 100,000 DZD in that currency.
 *
 * Rates live in `currencies.ts`; this file only maps country to currency.
 */
import {
  CURRENCY_TABLE, DZD_PER_USD_PARALLEL, RATES_AS_OF,
  currencyInfo, dzdRate, parallelPremiumPct, roundToCurrency,
  type CurrencyInfo,
} from './currencies.ts';

/** Countries that may never be registered. Matched on name and ISO code. */
const EXCLUDED = new Set(['israel', 'il', 'isr']);

/** Starting credit, expressed in dinars at the Square Port-Saïd street rate. */
export const STARTING_CREDIT_DZD = 100_000;

export interface CountryInfo {
  name: string;
  code: string;
  currency: string;
  symbol: string;
  currencyName: string;
  /** Street DZD per 1 unit of this country's currency. */
  dzdRate: number;
}

/* name, ISO 3166-1 alpha-2, currency code */
const ROWS: Array<[string, string, string]> = [
  ['Afghanistan', 'AF', 'AFN'], ['Albania', 'AL', 'ALL'], ['Algeria', 'DZ', 'DZD'],
  ['Andorra', 'AD', 'EUR'], ['Angola', 'AO', 'AOA'], ['Antigua and Barbuda', 'AG', 'XCD'],
  ['Argentina', 'AR', 'ARS'], ['Armenia', 'AM', 'AMD'], ['Aruba', 'AW', 'AWG'],
  ['Australia', 'AU', 'AUD'], ['Austria', 'AT', 'EUR'], ['Azerbaijan', 'AZ', 'AZN'],
  ['Bahamas', 'BS', 'BSD'], ['Bahrain', 'BH', 'BHD'], ['Bangladesh', 'BD', 'BDT'],
  ['Barbados', 'BB', 'BBD'], ['Belarus', 'BY', 'BYN'], ['Belgium', 'BE', 'EUR'],
  ['Belize', 'BZ', 'BZD'], ['Benin', 'BJ', 'XOF'], ['Bermuda', 'BM', 'BMD'],
  ['Bhutan', 'BT', 'INR'], ['Bolivia', 'BO', 'BOB'], ['Bosnia and Herzegovina', 'BA', 'BAM'],
  ['Botswana', 'BW', 'BWP'], ['Brazil', 'BR', 'BRL'], ['Brunei', 'BN', 'BND'],
  ['Bulgaria', 'BG', 'BGN'], ['Burkina Faso', 'BF', 'XOF'], ['Burundi', 'BI', 'BIF'],
  ['Cambodia', 'KH', 'KHR'], ['Cameroon', 'CM', 'XAF'], ['Canada', 'CA', 'CAD'],
  ['Cape Verde', 'CV', 'CVE'], ['Cayman Islands', 'KY', 'KYD'],
  ['Central African Republic', 'CF', 'XAF'], ['Chad', 'TD', 'XAF'], ['Chile', 'CL', 'CLP'],
  ['China', 'CN', 'CNY'], ['Colombia', 'CO', 'COP'], ['Comoros', 'KM', 'KMF'],
  ['Congo (Brazzaville)', 'CG', 'XAF'], ['Congo (Kinshasa)', 'CD', 'CDF'],
  ['Costa Rica', 'CR', 'CRC'], ['Croatia', 'HR', 'EUR'], ['Cuba', 'CU', 'CUP'],
  ['Curacao', 'CW', 'ANG'], ['Cyprus', 'CY', 'EUR'], ['Czechia', 'CZ', 'CZK'],
  ['Denmark', 'DK', 'DKK'], ['Djibouti', 'DJ', 'DJF'], ['Dominica', 'DM', 'XCD'],
  ['Dominican Republic', 'DO', 'DOP'], ['Ecuador', 'EC', 'USD'], ['Egypt', 'EG', 'EGP'],
  ['El Salvador', 'SV', 'USD'], ['Equatorial Guinea', 'GQ', 'XAF'], ['Eritrea', 'ER', 'ERN'],
  ['Estonia', 'EE', 'EUR'], ['Eswatini', 'SZ', 'SZL'], ['Ethiopia', 'ET', 'ETB'],
  ['Fiji', 'FJ', 'FJD'], ['Finland', 'FI', 'EUR'], ['France', 'FR', 'EUR'],
  ['Gabon', 'GA', 'XAF'], ['Gambia', 'GM', 'GMD'], ['Georgia', 'GE', 'GEL'],
  ['Germany', 'DE', 'EUR'], ['Ghana', 'GH', 'GHS'], ['Gibraltar', 'GI', 'GBP'],
  ['Greece', 'GR', 'EUR'], ['Grenada', 'GD', 'XCD'], ['Guatemala', 'GT', 'GTQ'],
  ['Guinea', 'GN', 'GNF'], ['Guinea-Bissau', 'GW', 'XOF'], ['Guyana', 'GY', 'GYD'],
  ['Haiti', 'HT', 'HTG'], ['Honduras', 'HN', 'HNL'], ['Hong Kong', 'HK', 'HKD'],
  ['Hungary', 'HU', 'HUF'], ['Iceland', 'IS', 'ISK'], ['India', 'IN', 'INR'],
  ['Indonesia', 'ID', 'IDR'], ['Iran', 'IR', 'IRR'], ['Iraq', 'IQ', 'IQD'],
  ['Ireland', 'IE', 'EUR'], ['Italy', 'IT', 'EUR'], ['Ivory Coast', 'CI', 'XOF'],
  ['Jamaica', 'JM', 'JMD'], ['Japan', 'JP', 'JPY'], ['Jordan', 'JO', 'JOD'],
  ['Kazakhstan', 'KZ', 'KZT'], ['Kenya', 'KE', 'KES'], ['Kiribati', 'KI', 'AUD'],
  ['Kosovo', 'XK', 'EUR'], ['Kuwait', 'KW', 'KWD'], ['Kyrgyzstan', 'KG', 'KGS'],
  ['Laos', 'LA', 'LAK'], ['Latvia', 'LV', 'EUR'], ['Lebanon', 'LB', 'LBP'],
  ['Lesotho', 'LS', 'LSL'], ['Liberia', 'LR', 'LRD'], ['Libya', 'LY', 'LYD'],
  ['Liechtenstein', 'LI', 'CHF'], ['Lithuania', 'LT', 'EUR'], ['Luxembourg', 'LU', 'EUR'],
  ['Macao', 'MO', 'MOP'], ['Madagascar', 'MG', 'MGA'], ['Malawi', 'MW', 'MWK'],
  ['Malaysia', 'MY', 'MYR'], ['Maldives', 'MV', 'MVR'], ['Mali', 'ML', 'XOF'],
  ['Malta', 'MT', 'EUR'], ['Marshall Islands', 'MH', 'USD'], ['Mauritania', 'MR', 'MRU'],
  ['Mauritius', 'MU', 'MUR'], ['Mexico', 'MX', 'MXN'], ['Micronesia', 'FM', 'USD'],
  ['Moldova', 'MD', 'MDL'], ['Monaco', 'MC', 'EUR'], ['Mongolia', 'MN', 'MNT'],
  ['Montenegro', 'ME', 'EUR'], ['Morocco', 'MA', 'MAD'], ['Mozambique', 'MZ', 'MZN'],
  ['Myanmar', 'MM', 'MMK'], ['Namibia', 'NA', 'NAD'], ['Nauru', 'NR', 'AUD'],
  ['Nepal', 'NP', 'NPR'], ['Netherlands', 'NL', 'EUR'], ['New Zealand', 'NZ', 'NZD'],
  ['Nicaragua', 'NI', 'NIO'], ['Niger', 'NE', 'XOF'], ['Nigeria', 'NG', 'NGN'],
  ['North Macedonia', 'MK', 'MKD'], ['Norway', 'NO', 'NOK'], ['Oman', 'OM', 'OMR'],
  ['Pakistan', 'PK', 'PKR'], ['Palau', 'PW', 'USD'], ['Palestine', 'PS', 'JOD'],
  ['Panama', 'PA', 'PAB'], ['Papua New Guinea', 'PG', 'PGK'], ['Paraguay', 'PY', 'PYG'],
  ['Peru', 'PE', 'PEN'], ['Philippines', 'PH', 'PHP'], ['Poland', 'PL', 'PLN'],
  ['Portugal', 'PT', 'EUR'], ['Qatar', 'QA', 'QAR'], ['Romania', 'RO', 'RON'],
  ['Russia', 'RU', 'RUB'], ['Rwanda', 'RW', 'RWF'], ['Saint Kitts and Nevis', 'KN', 'XCD'],
  ['Saint Lucia', 'LC', 'XCD'], ['Saint Vincent and the Grenadines', 'VC', 'XCD'],
  ['Samoa', 'WS', 'WST'], ['San Marino', 'SM', 'EUR'], ['Sao Tome and Principe', 'ST', 'STN'],
  ['Saudi Arabia', 'SA', 'SAR'], ['Senegal', 'SN', 'XOF'], ['Serbia', 'RS', 'RSD'],
  ['Seychelles', 'SC', 'SCR'], ['Sierra Leone', 'SL', 'SLE'], ['Singapore', 'SG', 'SGD'],
  ['Slovakia', 'SK', 'EUR'], ['Slovenia', 'SI', 'EUR'], ['Solomon Islands', 'SB', 'SBD'],
  ['Somalia', 'SO', 'SOS'], ['South Africa', 'ZA', 'ZAR'], ['South Korea', 'KR', 'KRW'],
  ['South Sudan', 'SS', 'SSP'], ['Spain', 'ES', 'EUR'], ['Sri Lanka', 'LK', 'LKR'],
  ['Sudan', 'SD', 'SDG'], ['Suriname', 'SR', 'SRD'], ['Sweden', 'SE', 'SEK'],
  ['Switzerland', 'CH', 'CHF'], ['Syria', 'SY', 'SYP'], ['Taiwan', 'TW', 'TWD'],
  ['Tajikistan', 'TJ', 'TJS'], ['Tanzania', 'TZ', 'TZS'], ['Thailand', 'TH', 'THB'],
  ['Timor-Leste', 'TL', 'USD'], ['Togo', 'TG', 'XOF'], ['Tonga', 'TO', 'TOP'],
  ['Trinidad and Tobago', 'TT', 'TTD'], ['Tunisia', 'TN', 'TND'], ['Turkey', 'TR', 'TRY'],
  ['Turkmenistan', 'TM', 'TMT'], ['Tuvalu', 'TV', 'AUD'], ['Uganda', 'UG', 'UGX'],
  ['Ukraine', 'UA', 'UAH'], ['United Arab Emirates', 'AE', 'AED'],
  ['United Kingdom', 'GB', 'GBP'], ['United States', 'US', 'USD'], ['Uruguay', 'UY', 'UYU'],
  ['Uzbekistan', 'UZ', 'UZS'], ['Vanuatu', 'VU', 'VUV'], ['Vatican City', 'VA', 'EUR'],
  ['Venezuela', 'VE', 'VES'], ['Vietnam', 'VN', 'VND'], ['Yemen', 'YE', 'YER'],
  ['Zambia', 'ZM', 'ZMW'], ['Zimbabwe', 'ZW', 'ZWG'],
];

export const COUNTRIES: CountryInfo[] = ROWS
  .filter(([name, code]) => !EXCLUDED.has(name.toLowerCase()) && !EXCLUDED.has(code.toLowerCase()))
  .map(([name, code, currency]) => {
    const info = CURRENCY_TABLE[currency];
    if (!info) throw new Error(`[countries] ${name} references unknown currency ${currency}`);
    return {
      name, code, currency,
      symbol: info.symbol,
      currencyName: info.name,
      dzdRate: dzdRate(currency),
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * Parallel-market DZD per unit, for every currency the platform knows.
 * Kept as a plain record for callers that only need the headline rate.
 */
export const BLACK_MARKET_RATES: Record<string, number> = Object.fromEntries(
  Object.keys(CURRENCY_TABLE).map(code => [code, dzdRate(code)]),
);

/** 100,000 DZD of street purchasing power, expressed in `currency`. */
export function getStartingBalanceInCurrency(currency: string): number {
  const rate = dzdRate(currency);
  if (!rate) return STARTING_CREDIT_DZD;
  return roundToCurrency(STARTING_CREDIT_DZD / rate, currency);
}

export function findCountry(nameOrCode: string): CountryInfo | undefined {
  if (!nameOrCode) return undefined;
  const clean = nameOrCode.trim().toLowerCase();
  if (EXCLUDED.has(clean)) return undefined;
  return COUNTRIES.find(c => c.name.toLowerCase() === clean || c.code.toLowerCase() === clean);
}

export function isValidCountry(nameOrCode: string): boolean {
  return findCountry(nameOrCode) !== undefined;
}

export { DZD_PER_USD_PARALLEL, RATES_AS_OF, currencyInfo, dzdRate, parallelPremiumPct, roundToCurrency };
export type { CurrencyInfo };
