import { useEffect, useMemo, useState, type FormEvent } from 'react';
import CurrencyPicker from './CurrencyPicker';
import { API, fetchQuotePreview, type Wallet } from '../hooks/useMarket';
import { amount as fmtAmount, decimalsOf, num, pct, rate as fmtRate } from '../utils/format';
import { IconArrowDown, IconCheck, IconSwap } from './Icons';
import styles from './TradePanel.module.css';

/**
 * The exchange form.
 *
 * The preview comes from `/api/quote`, so the rate and the amount received are the server's
 * numbers rather than a client-side guess that could disagree with the fill. Submitting is
 * blocked while the form is in a state the server would reject, and the reason is shown
 * inline instead of only failing on submit.
 */
export default function TradePanel({
  wallets, token, mainCurrency, initialFrom, initialTo, initialAmount, onTraded,
}: {
  wallets: Wallet[];
  token: string | null;
  mainCurrency: string;
  initialFrom?: string;
  initialTo?: string;
  initialAmount?: number;
  onTraded: () => void;
}) {
  const [from, setFrom] = useState(initialFrom ?? mainCurrency);
  const [to, setTo] = useState(initialTo ?? (mainCurrency === 'EUR' ? 'CHF' : 'EUR'));
  const [input, setInput] = useState(initialAmount ? String(initialAmount) : '');
  const [preview, setPreview] = useState<{ mid: number; rate: number; receive: number | null; change24h: number } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const balances = useMemo(
    () => Object.fromEntries(wallets.map(w => [w.currency, w.balance])),
    [wallets],
  );
  const balance = balances[from] ?? 0;
  const parsed = Number(input);
  const valid = Number.isFinite(parsed) && parsed > 0;

  useEffect(() => { setFrom(initialFrom ?? mainCurrency); }, [initialFrom, mainCurrency]);
  useEffect(() => { if (initialTo) setTo(initialTo); }, [initialTo]);
  useEffect(() => { if (initialAmount) setInput(String(initialAmount)); }, [initialAmount]);

  // Re-price whenever the pair or size changes, and keep it fresh while the form is open.
  useEffect(() => {
    if (from === to) { setPreview(null); return; }
    let live = true;
    const load = async () => {
      const q = await fetchQuotePreview(from, to, valid ? parsed : 1);
      if (live) setPreview(q);
    };
    void load();
    const id = setInterval(() => void load(), 5_000);
    return () => { live = false; clearInterval(id); };
  }, [from, to, parsed, valid]);

  const blocker = from === to
    ? 'Pick two different currencies.'
    : !valid
      ? ''
      : parsed > balance
        ? `You hold ${fmtAmount(balance, from)} ${from}.`
        : '';

  function swap() {
    setFrom(to);
    setTo(from);
    setError('');
    setDone('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setDone('');
    if (!valid) { setError('Enter an amount greater than zero.'); return; }
    if (from === to) { setError('Pick two different currencies.'); return; }
    if (parsed > balance) { setError(`Insufficient balance. You hold ${fmtAmount(balance, from)} ${from}.`); return; }

    setPending(true);
    try {
      const r = await fetch(`${API}/api/trades`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ fromCurrency: from, toCurrency: to, fromAmount: parsed }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { setError(data.message ?? 'The trade was not accepted.'); return; }
      setDone(`Filled ${fmtAmount(parsed, from)} ${from} into ${fmtAmount(data.trade.toAmount, to)} ${to}`);
      setInput('');
      onTraded();
    } catch {
      setError('Could not reach the exchange. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className={styles.panel} onSubmit={submit}>
      <div className={styles.field}>
        <div className={styles.fieldHead}>
          <label htmlFor="trade-from">From</label>
          <span className={styles.balance}>
            {fmtAmount(balance, from)} {from} available
          </span>
        </div>
        <div className={styles.row}>
          <CurrencyPicker id="trade-from" label="Sell currency" value={from} onChange={setFrom} balances={balances} exclude={to} />
          <div className={styles.amountWrap}>
            <input
              className={styles.amount}
              type="number" min="0" step="any" inputMode="decimal" placeholder="0.00"
              value={input} onChange={e => { setInput(e.target.value); setDone(''); setError(''); }}
              aria-label={`Amount of ${from} to sell`}
            />
            <button
              type="button" className={styles.maxBtn}
              onClick={() => setInput(String(Number(balance.toFixed(decimalsOf(from)))))}
              disabled={balance <= 0}
            >
              Max
            </button>
          </div>
        </div>
      </div>

      <div className={styles.swapRow}>
        <span className={styles.swapLine} />
        <button type="button" className={styles.swapBtn} onClick={swap} aria-label="Swap the two currencies">
          <IconSwap size={15} />
        </button>
        <span className={styles.swapLine} />
      </div>

      <div className={styles.field}>
        <div className={styles.fieldHead}>
          <label htmlFor="trade-to">To</label>
          <span className={styles.balance}>{fmtAmount(balances[to] ?? 0, to)} {to} held</span>
        </div>
        <div className={styles.row}>
          <CurrencyPicker id="trade-to" label="Buy currency" value={to} onChange={setTo} balances={balances} exclude={from} />
          <div className={styles.receive} aria-live="polite">
            {valid && preview?.receive != null ? fmtAmount(preview.receive, to) : <span className={styles.receiveIdle}>—</span>}
          </div>
        </div>
      </div>

      {preview && from !== to && (
        <dl className={styles.quote}>
          <div><dt>Parallel mid</dt><dd>1 {from} = {fmtRate(preview.mid)} {to}</dd></div>
          <div><dt>Your fill</dt><dd>1 {from} = {fmtRate(preview.rate)} {to}</dd></div>
          <div><dt>Desk spread</dt><dd>{num((1 - preview.rate / preview.mid) * 100, 2)}%</dd></div>
          <div><dt>24h</dt><dd className={preview.change24h >= 0 ? styles.up : styles.down}>{pct(preview.change24h)}</dd></div>
        </dl>
      )}

      {blocker && !error && <p className={styles.hint}><IconArrowDown size={13} /> {blocker}</p>}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {done && <p className={styles.success} role="status"><IconCheck size={14} /> {done}</p>}

      <button
        type="submit"
        className={styles.submit}
        disabled={pending || !valid || from === to || parsed > balance}
      >
        {pending ? <span className="spinner" /> : null}
        {pending ? 'Executing' : 'Execute exchange'}
      </button>
    </form>
  );
}
