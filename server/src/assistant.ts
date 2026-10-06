/**
 * Zizz — market desk assistant.
 *
 * Answers are computed from live engine prices, the parallel-rate table and the caller's
 * real wallet balances. Nothing here is a canned market opinion: if a number appears in a
 * reply, it was derived from state at the moment of the request. When a question cannot be
 * answered from that state, the assistant says so rather than inventing a figure.
 *
 * Replies may carry an `action`, which the client renders as a one-click button (for example
 * pre-filling the trade panel), so the assistant can do something instead of only talking.
 */
import {
  CURRENCY_META, CURRENCIES, CHART_PAIRS, MAJOR_CURRENCIES, SPREAD, WEEKLY_LIMIT_USD,
  STARTING_DZD, DZD_PER_USD_PARALLEL, RATES_AS_OF,
  currencyInfo, isCurrency, parallelPremiumPct, roundToCurrency, type Currency,
} from './config.ts';
import { midRate, quoteFor, usdPrice } from './market.ts';

export interface AssistantContext {
  name: string;
  country: string;
  mainCurrency: Currency;
  /** currency -> balance */
  balances: Record<string, number>;
  weeklyUsedUsd: number;
  tradeCount: number;
}

export interface AssistantAction {
  type: 'trade' | 'chart';
  from?: Currency;
  to?: Currency;
  amount?: number;
  label: string;
}

export interface AssistantReply {
  text: string;
  action?: AssistantAction;
  /** Short labels the client offers as follow-up chips. */
  suggestions: string[];
}

/* ------------------------------------------------------------------ */
/* Formatting                                                         */
/* ------------------------------------------------------------------ */

function num(n: number, decimals = 2): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

/** Format an amount with the digit count that currency actually uses. */
function money(amount: number, code: Currency): string {
  const info = currencyInfo(code);
  const d = info?.decimals ?? 2;
  return `${num(amount, d)} ${code}`;
}

/** A rate needs more digits the smaller it is. */
function rateStr(rate: number): string {
  if (rate === 0) return '0';
  if (rate >= 1000) return num(rate, 2);
  if (rate >= 1) return num(rate, 4);
  if (rate >= 0.0001) return num(rate, 6);
  return rate.toExponential(4);
}

const pct = (v: number): string => `${v >= 0 ? '+' : ''}${num(v, 2)}%`;

/** A hard currency to suggest trading into, never the one the user already holds as main. */
function otherHardCurrency(main: Currency, prefer: Currency = 'CHF'): Currency {
  if (main !== prefer) return prefer;
  return prefer === 'CHF' ? 'EUR' : 'CHF';
}

/* ------------------------------------------------------------------ */
/* Currency resolution                                                */
/* ------------------------------------------------------------------ */

/** Words users type instead of ISO codes. */
const ALIASES: Record<string, Currency> = {
  dinar: 'DZD', dinars: 'DZD', dzd: 'DZD', algerian: 'DZD', da: 'DZD', dinard: 'DZD',
  euro: 'EUR', euros: 'EUR', eur: 'EUR',
  dollar: 'USD', dollars: 'USD', usd: 'USD', buck: 'USD', bucks: 'USD',
  pound: 'GBP', pounds: 'GBP', sterling: 'GBP', gbp: 'GBP',
  franc: 'CHF', francs: 'CHF', 'franc suisse': 'CHF', swiss: 'CHF', chf: 'CHF',
  yen: 'JPY', jpy: 'JPY',
  dirham: 'AED', dirhams: 'AED', aed: 'AED',
  riyal: 'SAR', riyals: 'SAR', sar: 'SAR',
  kuwaiti: 'KWD', kwd: 'KWD',
  lira: 'TRY', liras: 'TRY', try: 'TRY',
  yuan: 'CNY', renminbi: 'CNY',
  rand: 'ZAR', rupee: 'INR', rupees: 'INR',
  real: 'BRL', reais: 'BRL', peso: 'MXN', pesos: 'MXN',
  krona: 'SEK', krone: 'NOK', won: 'KRW', ringgit: 'MYR', baht: 'THB',
  naira: 'NGN',
};

/** Resolve one token to a currency code, or null. */
function resolveCurrency(token: string): Currency | null {
  const t = token.trim().toLowerCase();
  if (!t) return null;
  const upper = t.toUpperCase();
  if (isCurrency(upper)) return upper;
  if (ALIASES[t] && isCurrency(ALIASES[t])) return ALIASES[t];
  // Full currency name, e.g. "swiss franc", "kuwaiti dinar".
  const byName = CURRENCIES.find(c => CURRENCY_META[c].name.toLowerCase() === t);
  return byName ?? null;
}

/** Every currency mentioned anywhere in the message, in order of appearance. */
function mentionedCurrencies(text: string): Currency[] {
  const found: Currency[] = [];
  const push = (c: Currency | null) => { if (c && !found.includes(c)) found.push(c); };

  // Codes first, so "USD" beats the word "dollar" elsewhere in the sentence.
  for (const m of text.toUpperCase().matchAll(/\b[A-Z]{3}\b/g)) {
    if (isCurrency(m[0])) push(m[0]);
  }
  const lower = text.toLowerCase();
  for (const [word, code] of Object.entries(ALIASES)) {
    if (new RegExp(`\\b${word}\\b`).test(lower)) push(code);
  }
  for (const c of CURRENCIES) {
    if (lower.includes(CURRENCY_META[c].name.toLowerCase())) push(c);
  }
  return found;
}

/* ------------------------------------------------------------------ */
/* Portfolio maths                                                    */
/* ------------------------------------------------------------------ */

interface Holding { currency: Currency; balance: number; usd: number; share: number; }

function holdings(ctx: AssistantContext): { rows: Holding[]; totalUsd: number } {
  const rows: Holding[] = [];
  let totalUsd = 0;
  for (const [currency, balance] of Object.entries(ctx.balances)) {
    if (!isCurrency(currency) || balance <= 0) continue;
    const usd = balance * usdPrice(currency);
    totalUsd += usd;
    rows.push({ currency, balance, usd, share: 0 });
  }
  for (const r of rows) r.share = totalUsd > 0 ? (r.usd / totalUsd) * 100 : 0;
  rows.sort((a, b) => b.usd - a.usd);
  return { rows, totalUsd };
}

/* ------------------------------------------------------------------ */
/* Intent handlers                                                    */
/* ------------------------------------------------------------------ */

/** "convert 500 eur to dzd", "1200 chf in dinars", "how much is 50 usd worth in gbp" */
function tryConversion(text: string, ctx: AssistantContext): AssistantReply | null {
  const m = text.match(
    /(\d[\d\s,]*(?:\.\d+)?)\s*([a-z]{3}\b|[a-z]{4,}\b)?\s*(?:to|in|into|->|=>|for|worth in|as)\s+([a-z]{3}\b|[a-z]{4,}(?:\s[a-z]+)?)/i,
  );
  if (!m) return null;

  const amount = Number(m[1].replace(/[\s,]/g, ''));
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const from = resolveCurrency(m[2] ?? '') ?? ctx.mainCurrency;
  const to = resolveCurrency(m[3] ?? '');
  if (!to || from === to) return null;

  const mid = midRate(from, to);
  if (!mid) return null;

  // What the desk actually fills at: mid, minus our side of the spread.
  const executed = mid * (1 - SPREAD);
  const gross = roundToCurrency(amount * mid, to);
  const net = roundToCurrency(amount * executed, to);
  const balance = ctx.balances[from] ?? 0;
  const q = quoteFor(from, to);

  const lines = [
    `${money(amount, from)} converts to ${money(net, to)} at the live parallel mid.`,
    '',
    `Mid rate       1 ${from} = ${rateStr(mid)} ${to}`,
    `Your fill      1 ${from} = ${rateStr(executed)} ${to}  (${num(SPREAD * 100, 2)}% desk spread)`,
    `Mid value      ${money(gross, to)}`,
    `Spread cost    ${money(roundToCurrency(gross - net, to), to)}`,
  ];
  if (q) lines.push(`24h move       ${pct(q.change24h)} on ${from}/${to}`);

  // Only talk about the DZD reference leg when it adds something.
  if (from !== 'DZD' && to !== 'DZD') {
    lines.push('', `Street reference: ${money(amount, from)} is ${money(roundToCurrency(amount * midRate(from, 'DZD'), 'DZD'), 'DZD')} at the Square Port-Saïd cash rate.`);
  }

  if (balance < amount) {
    lines.push('', `Heads up: your ${from} wallet holds ${money(balance, from)}, so this exact size is not currently funded.`);
  }

  return {
    text: lines.join('\n'),
    action: balance >= amount
      ? { type: 'trade', from, to, amount, label: `Execute ${money(amount, from)} to ${to}` }
      : { type: 'trade', from, to, label: `Open ${from}/${to} in the trade panel` },
    suggestions: [`${to} rate today`, 'Show my portfolio', `Compare ${from} and ${to}`],
  };
}

/** "what's the euro rate", "chf/dzd", "how is the pound doing" */
function tryRate(text: string, ctx: AssistantContext): AssistantReply | null {
  const asksRate = /\brate|price|quote|how (?:is|are|much|'s)|worth|doing|today|level|trading\b/i.test(text);
  const mentioned = mentionedCurrencies(text);
  if (!asksRate || mentioned.length === 0) return null;

  const explicitPair = text.match(/\b([a-z]{3})\s*\/\s*([a-z]{3})\b/i);
  const base = explicitPair ? resolveCurrency(explicitPair[1]) ?? mentioned[0] : mentioned[0];
  const quote = explicitPair
    ? resolveCurrency(explicitPair[2]) ?? 'DZD'
    : (mentioned[1] ?? (base === ctx.mainCurrency ? 'DZD' : ctx.mainCurrency));
  if (!base || !quote || base === quote) return null;

  const q = quoteFor(base, quote);
  if (!q) return null;

  const meta = CURRENCY_META[base];
  const premium = parallelPremiumPct(base);
  const lines = [
    `${base}/${quote} — ${meta.name}`,
    '',
    `Parallel mid   ${rateStr(q.price)} ${quote}`,
    `Desk buy       ${rateStr(q.price * (1 - SPREAD))} ${quote}`,
    `Desk sell      ${rateStr(q.price * (1 + SPREAD))} ${quote}`,
    `24h change     ${pct(q.change24h)}`,
    `Session range  ${rateStr(q.dayLow)} to ${rateStr(q.dayHigh)}`,
  ];

  if (base !== 'DZD') {
    lines.push(`Street in DZD  ${rateStr(midRate(base, 'DZD'))} DA per 1 ${base}`);
  }
  if (premium !== null && meta.officialUnitsPerUsd) {
    const officialInUsd = 1 / meta.officialUnitsPerUsd;
    lines.push(
      '',
      `${base} runs a genuine parallel market. The official rate is ${num(meta.officialUnitsPerUsd, meta.officialUnitsPerUsd >= 1000 ? 0 : 2)} ${base} per USD; the street clears at ${num(meta.unitsPerUsd, meta.unitsPerUsd >= 1000 ? 0 : 2)}. That is a ${pct(premium)} gap, and the street number is what Zizz quotes.`,
    );
    void officialInUsd;
  } else if (base !== 'USD') {
    lines.push('', `${base} has no parallel market of its own: the street rate and the interbank rate are the same, so this is a clean market price.`);
  }

  return {
    text: lines.join('\n'),
    action: { type: 'trade', from: quote, to: base, label: `Trade ${quote} into ${base}` },
    suggestions: [`Convert 1000 ${quote} to ${base}`, 'Best performers today', 'Why is the street rate higher than the bank?'],
  };
}

/** "my portfolio", "what's my balance", "how much do I have" */
function tryPortfolio(text: string, ctx: AssistantContext): AssistantReply | null {
  if (!/\b(portfolio|balance|balances|wallet|wallets|holdings|how much do i|my money|net worth|total)\b/i.test(text)) return null;

  const { rows, totalUsd } = holdings(ctx);
  if (rows.length === 0) {
    return {
      text: 'Your wallets are all empty right now, so there is nothing to value. Your starting credit lands in your main wallet when the account is created.',
      suggestions: ['How does my starting credit work?', 'EUR rate today'],
    };
  }

  const main = ctx.mainCurrency;
  const totalMain = roundToCurrency(totalUsd / usdPrice(main), main);
  const totalDzd = roundToCurrency(totalUsd * DZD_PER_USD_PARALLEL, 'DZD');

  const lines = [
    `Portfolio for ${ctx.name} — ${ctx.country}`,
    '',
    `Total value    ${money(totalMain, main)}`,
    `               ${money(roundToCurrency(totalUsd, 'USD'), 'USD')} / ${money(totalDzd, 'DZD')} street`,
    `Wallets funded ${rows.length} of ${Object.keys(ctx.balances).length}`,
    '',
    'Allocation',
  ];
  for (const r of rows.slice(0, 10)) {
    const bar = '#'.repeat(Math.max(1, Math.round(r.share / 4)));
    lines.push(`  ${r.currency.padEnd(4)} ${num(r.share, 1).padStart(5)}%  ${bar}  ${money(r.balance, r.currency)}`);
  }
  if (rows.length > 10) lines.push(`  ...and ${rows.length - 10} smaller positions`);

  const top = rows[0];
  const hardShare = rows
    .filter(r => (MAJOR_CURRENCIES as readonly string[]).includes(r.currency) && r.currency !== main)
    .reduce((s, r) => s + r.share, 0);

  lines.push(
    '',
    `Concentration: ${num(top.share, 1)}% sits in ${top.currency}. ${num(hardShare, 1)}% is held in hard currencies outside your home unit.`,
  );
  if (hardShare < 20) {
    lines.push(`With that little outside ${main}, your purchasing power tracks ${main} almost one-for-one. Moving part of it into CHF, EUR or USD is the usual way to damp that.`);
  }

  return {
    text: lines.join('\n'),
    action: { type: 'trade', from: top.currency, label: 'Rebalance from your largest position' },
    suggestions: ['Best performers today', `Convert 10000 ${main} to ${otherHardCurrency(main)}`, 'Weekly limit status'],
  };
}

/** "best performers", "what moved today", "biggest movers" */
function tryMovers(text: string): AssistantReply | null {
  if (!/\b(best|worst|top|movers|moved|moving|performers|gainers|losers|biggest)\b/i.test(text)) return null;

  const ranked = CHART_PAIRS
    .map(p => quoteFor(p.base, p.quote))
    .filter((q): q is NonNullable<typeof q> => q !== null)
    .sort((a, b) => b.change24h - a.change24h);
  if (ranked.length === 0) return null;

  const lines = ['24h movers across the pairs Zizz quotes', ''];
  for (const q of ranked.slice(0, 5)) {
    lines.push(`  ${q.pair.padEnd(9)} ${rateStr(q.price).padStart(12)}  ${pct(q.change24h).padStart(8)}`);
  }
  lines.push('', 'Weakest');
  for (const q of ranked.slice(-3).reverse()) {
    lines.push(`  ${q.pair.padEnd(9)} ${rateStr(q.price).padStart(12)}  ${pct(q.change24h).padStart(8)}`);
  }
  const best = ranked[0];
  lines.push(
    '',
    `${best.base} is the strongest leg against ${best.quote} over the last 24 hours at ${pct(best.change24h)}. One day of movement is noise, not a trend — treat it as a starting point, not a signal.`,
  );

  return {
    text: lines.join('\n'),
    action: { type: 'chart', from: best.base, to: best.quote, label: `Chart ${best.pair}` },
    suggestions: ['Show my portfolio', `${best.base} rate today`],
  };
}

/** "why is the black market higher", "official vs street", "bank rate" */
function tryParallelExplainer(text: string, ctx: AssistantContext): AssistantReply | null {
  if (!/\b(black market|parallel|street|official|bank rate|bank price|square|premium|why.*(higher|gap|differ)|difference)\b/i.test(text)) return null;

  const subject = mentionedCurrencies(text).find(c => parallelPremiumPct(c) !== null)
    ?? (parallelPremiumPct(ctx.mainCurrency) !== null ? ctx.mainCurrency : 'DZD');
  const meta = CURRENCY_META[subject];
  const premium = parallelPremiumPct(subject);

  const lines = [
    'Official rate versus street rate',
    '',
    'Zizz quotes the parallel (street cash) market throughout. Where a country runs capital controls, the posted bank rate is an administered number you cannot transact at in size, while the street rate is the price real cash actually changes hands at.',
  ];

  if (premium !== null && meta.officialUnitsPerUsd) {
    lines.push(
      '',
      `${subject} — ${meta.name}`,
      `  Official   ${num(meta.officialUnitsPerUsd, meta.officialUnitsPerUsd >= 1000 ? 0 : 2)} ${subject} per USD`,
      `  Street     ${num(meta.unitsPerUsd, meta.unitsPerUsd >= 1000 ? 0 : 2)} ${subject} per USD`,
      `  Premium    ${pct(premium)}`,
    );
  }

  const others = CURRENCIES
    .filter(c => parallelPremiumPct(c) !== null && c !== subject)
    .sort((a, b) => (parallelPremiumPct(b) ?? 0) - (parallelPremiumPct(a) ?? 0))
    .slice(0, 6);
  if (others.length > 0) {
    lines.push('', 'Widest gaps the platform tracks');
    for (const c of others) {
      lines.push(`  ${c.padEnd(4)} ${pct(parallelPremiumPct(c)!).padStart(10)}  ${CURRENCY_META[c].name}`);
    }
  }

  lines.push(
    '',
    'What drives the gap: currency quotas for citizens, import licensing, and a central bank that will not supply dollars at the posted price. Demand reroutes to cash desks, and the street price is where it clears.',
    '',
    `These are seeded reference rates as of ${RATES_AS_OF}, not a live street feed. Real parallel rates move daily and vary by city and by desk.`,
  );

  return {
    text: lines.join('\n'),
    suggestions: ['EUR rate today', 'Show my portfolio', 'How does my starting credit work?'],
  };
}

/** "how does my card work", "starting credit", "100000" */
function tryCredit(text: string, ctx: AssistantContext): AssistantReply | null {
  if (!/\b(card|credit|starting|initial|100[,\s]?000|100k|seed|how much did i get|why do i have)\b/i.test(text)) return null;

  const main = ctx.mainCurrency;
  const meta = CURRENCY_META[main];
  const rate = midRate(main, 'DZD');
  const seeded = roundToCurrency(STARTING_DZD / (rate || 1), main);
  const current = ctx.balances[main] ?? 0;
  const delta = current - seeded;

  return {
    text: [
      'Your main wallet and starting credit',
      '',
      `Country        ${ctx.country}`,
      `Main wallet    ${main} — ${meta.name} (${meta.symbol})`,
      `Seeded with    ${money(seeded, main)}`,
      main === 'DZD'
      ? `Basis          ${num(STARTING_DZD, 0)} DZD at the Square Port-Saïd cash rate`
      : `Basis          ${num(STARTING_DZD, 0)} DZD of street purchasing power at ${rateStr(rate)} DA per ${main}`,
      `Balance now    ${money(current, main)} (${delta >= 0 ? '+' : ''}${money(roundToCurrency(delta, main), main)} since opening)`,
      '',
      `Every account opens with the same real purchasing power — ${num(STARTING_DZD, 0)} dinars at the Square Port-Saïd cash rate — converted into the currency of the country you registered from. Your main wallet is the one your card is denominated in; the sub-wallets in EUR, USD, GBP, CHF and the other hard currencies start empty and fill as you trade into them.`,
    ].join('\n'),
    action: { type: 'trade', from: main, to: otherHardCurrency(main), label: `Move some ${main} into a hard currency` },
    suggestions: ['Show my portfolio', `Convert 10000 ${main} to ${otherHardCurrency(main, 'EUR')}`, 'What is my weekly limit?'],
  };
}

/** "weekly limit", "how much can I trade" */
function tryLimit(text: string, ctx: AssistantContext): AssistantReply | null {
  if (!/\b(limit|quota|cap|how much can i (?:trade|exchange)|remaining)\b/i.test(text)) return null;

  const used = ctx.weeklyUsedUsd;
  const left = Math.max(0, WEEKLY_LIMIT_USD - used);
  const share = (used / WEEKLY_LIMIT_USD) * 100;
  const main = ctx.mainCurrency;

  return {
    text: [
      'Weekly exchange limit',
      '',
      `Allowance      ${money(WEEKLY_LIMIT_USD, 'USD')} of notional per week`,
      `Used           ${money(roundToCurrency(used, 'USD'), 'USD')} (${num(share, 1)}%)`,
      `Remaining      ${money(roundToCurrency(left, 'USD'), 'USD')}`,
      `In your unit   about ${money(roundToCurrency(left / usdPrice(main), main), main)}`,
      `Trades booked  ${ctx.tradeCount}`,
      '',
      'The limit counts the USD notional of everything you exchange, in either direction, and resets at the start of each calendar week.',
    ].join('\n'),
    suggestions: ['Show my portfolio', 'Best performers today'],
  };
}

/** "compare chf and eur", "chf vs eur" */
function tryCompare(text: string, ctx: AssistantContext): AssistantReply | null {
  if (!/\b(compare|versus|vs\.?|better|stronger|which should i)\b/i.test(text)) return null;
  const found = mentionedCurrencies(text).filter(c => c !== ctx.mainCurrency);
  const pair = found.length >= 2 ? found.slice(0, 2) : [found[0], 'EUR'].filter(Boolean) as Currency[];
  if (pair.length < 2 || pair[0] === pair[1]) return null;

  const [a, b] = pair;
  const lines = [`${a} against ${b}`, ''];
  for (const c of [a, b]) {
    const meta = CURRENCY_META[c];
    const q = quoteFor(c, ctx.mainCurrency);
    const prem = parallelPremiumPct(c);
    lines.push(
      `${c} — ${meta.name}`,
      `  Street DZD   ${rateStr(midRate(c, 'DZD'))} DA per unit`,
      `  Versus ${ctx.mainCurrency.padEnd(4)} ${q ? `${rateStr(q.price)} (${pct(q.change24h)} 24h)` : 'n/a'}`,
      `  Parallel gap ${prem === null ? 'none — clean market rate' : pct(prem)}`,
      '',
    );
  }
  const cross = midRate(a, b);
  const q = quoteFor(a, b);
  lines.push(
    `Cross          1 ${a} = ${rateStr(cross)} ${b}${q ? ` (${pct(q.change24h)} 24h)` : ''}`,
    '',
    `Both are real claims on different economies, so "better" depends on what you are protecting against. ${a} and ${b} only diverge meaningfully over months, not days — the 24h figures above are noise at this horizon.`,
  );

  return {
    text: lines.join('\n'),
    action: { type: 'chart', from: a, to: b, label: `Chart ${a}/${b}` },
    suggestions: [`Convert 1000 ${a} to ${b}`, 'Show my portfolio'],
  };
}

/** "what can you do", "help" */
function tryHelp(text: string, ctx: AssistantContext): AssistantReply | null {
  if (!/\b(help|what can you|who are you|hello|hi|hey|salam|bonjour|start|commands)\b/i.test(text)) return null;
  const main = ctx.mainCurrency;
  return {
    text: [
      `${ctx.name}, this is the Zizz market desk. I read your live wallet balances and the engine's current parallel prices, so every number I give you is computed from the state of your account right now.`,
      '',
      'Things worth asking:',
      `  Convert 2500 ${main} to CHF        exact fill, spread and street reference`,
      '  EUR/DZD rate                      mid, desk buy and sell, 24h range',
      '  Show my portfolio                 valuation, allocation, concentration',
      '  Best performers today             ranked 24h moves across quoted pairs',
      '  Why is the street rate higher?    official versus parallel, with the real gap',
      '  Compare CHF and EUR               side by side against your own currency',
      '  Weekly limit status               what you have used and what is left',
      '',
      `I will not pretend to forecast a price. I can tell you what something costs, what you hold, and how the street rate compares to the posted bank rate — and I will say so when I do not know.`,
    ].join('\n'),
    suggestions: ['Show my portfolio', `Convert 5000 ${main} to ${otherHardCurrency(main, 'EUR')}`, 'Best performers today'],
  };
}

/** Deliberately refuse to invent a forecast. */
function tryForecast(text: string): AssistantReply | null {
  if (!/\b(forecast|predict|prediction|will.*(rise|fall|go up|go down)|target|next week|tomorrow|should i buy|moon)\b/i.test(text)) return null;
  const ranked = CHART_PAIRS
    .map(p => quoteFor(p.base, p.quote))
    .filter((q): q is NonNullable<typeof q> => q !== null)
    .sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h));

  const lines = [
    'I do not forecast prices, and you should be suspicious of anything that does.',
    '',
    'What I can give you instead is what is actually true right now:',
    '',
  ];
  for (const q of ranked.slice(0, 4)) {
    lines.push(`  ${q.pair.padEnd(9)} ${rateStr(q.price).padStart(12)}  ${pct(q.change24h).padStart(8)} 24h  range ${rateStr(q.dayLow)} to ${rateStr(q.dayHigh)}`);
  }
  lines.push(
    '',
    'The durable structural facts are more useful than a price target: currencies under capital controls carry a persistent parallel premium, and hard currencies hold purchasing power against them over years. That is a reason to diversify, not a reason to time a trade.',
    '',
    'This is not financial advice, and I am not a licensed adviser.',
  );
  return { text: lines.join('\n'), suggestions: ['Show my portfolio', 'Why is the street rate higher than the bank?'] };
}

/* ------------------------------------------------------------------ */
/* Entry point                                                        */
/* ------------------------------------------------------------------ */

const HANDLERS = [
  tryConversion, tryCompare, tryPortfolio, tryLimit, tryCredit,
  tryMovers, tryForecast, tryParallelExplainer, tryRate, tryHelp,
] as const;

export function ask(input: string, ctx: AssistantContext): AssistantReply {
  const text = (input ?? '').trim();
  if (!text) {
    return { text: 'Ask me something about rates, your wallets, or a conversion.', suggestions: ['Show my portfolio', 'EUR rate today'] };
  }

  for (const handler of HANDLERS) {
    const reply = handler(text, ctx);
    if (reply) return reply;
  }

  // Nothing matched. Say so plainly, and show what is actually on hand.
  const mentioned = mentionedCurrencies(text);
  if (mentioned.length === 1) {
    const c = mentioned[0];
    const target = c === ctx.mainCurrency ? 'DZD' : ctx.mainCurrency;
    const q = quoteFor(c, target);
    return {
      text: [
        `I am not sure what you are asking about ${c}, so here is where it stands:`,
        '',
        `${c} — ${CURRENCY_META[c].name}`,
        `  ${c}/${target}  ${q ? `${rateStr(q.price)} (${pct(q.change24h)} 24h)` : 'n/a'}`,
        `  Street DZD   ${rateStr(midRate(c, 'DZD'))} DA per unit`,
        `  Your balance ${money(ctx.balances[c] ?? 0, c)}`,
        '',
        `Try "convert 1000 ${ctx.mainCurrency} to ${c}" or "${c} rate today".`,
      ].join('\n'),
      action: { type: 'trade', to: c, from: ctx.mainCurrency, label: `Trade ${ctx.mainCurrency} into ${c}` },
      suggestions: [`${c} rate today`, `Convert 1000 ${ctx.mainCurrency} to ${c}`],
    };
  }

  const { totalUsd } = holdings(ctx);
  return {
    text: [
      `I could not work out what you meant by that, and I would rather say so than guess.`,
      '',
      `What I can do: live conversions at the parallel rate, a rate card for any of the ${CURRENCIES.length} currencies on the platform, your portfolio valuation and allocation, 24h movers, your weekly limit, and an honest comparison of street versus official rates.`,
      '',
      `For reference, your wallets are worth about ${money(roundToCurrency(totalUsd, 'USD'), 'USD')} right now.`,
    ].join('\n'),
    suggestions: ['Show my portfolio', 'Best performers today', `Convert 1000 ${ctx.mainCurrency} to ${otherHardCurrency(ctx.mainCurrency, 'EUR')}`, 'What can you do?'],
  };
}
