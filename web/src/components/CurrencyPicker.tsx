import { useEffect, useMemo, useRef, useState } from 'react';
import { CURRENCY_TABLE } from '../data/currencies';
import styles from './CurrencyPicker.module.css';

/**
 * Searchable currency selector.
 *
 * A native select over 147 options is unusable, so this filters by code, name and symbol,
 * keeps the currencies the user actually holds pinned to the top, and supports keyboard
 * navigation. `balances` is optional: the markets view uses the picker with no account.
 */
export default function CurrencyPicker({
  value, onChange, balances, exclude, label, id,
}: {
  value: string;
  onChange: (code: string) => void;
  balances?: Record<string, number>;
  exclude?: string;
  label: string;
  id: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = Object.values(CURRENCY_TABLE).filter(c => c.code !== exclude);
    const matched = q
      ? all.filter(c =>
          c.code.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.symbol.toLowerCase().includes(q))
      : all;
    // Funded wallets first, then everything else alphabetically by code.
    return matched.sort((a, b) => {
      const fa = (balances?.[a.code] ?? 0) > 0 ? 1 : 0;
      const fb = (balances?.[b.code] ?? 0) > 0 ? 1 : 0;
      if (fa !== fb) return fb - fa;
      return a.code.localeCompare(b.code);
    });
  }, [query, exclude, balances]);

  useEffect(() => { setCursor(0); }, [query]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
    else setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  function pick(code: string) {
    onChange(code);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor(c => Math.min(c + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor(c => Math.max(c - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (options[cursor]) pick(options[cursor].code); }
    else if (e.key === 'Escape') { setOpen(false); }
  }

  const selected = CURRENCY_TABLE[value];

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <button
        type="button"
        id={id}
        className={styles.trigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${selected?.name ?? value}`}
        onClick={() => setOpen(o => !o)}
      >
        <span className={styles.code}>{value}</span>
        <span className={styles.triggerName}>{selected?.name ?? ''}</span>
        <span className={styles.caret} aria-hidden="true" />
      </button>

      {open && (
        <div className={styles.popover}>
          <input
            ref={inputRef}
            className={styles.search}
            placeholder="Search 147 currencies"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Search currencies"
          />
          <ul className={styles.list} role="listbox" aria-label={label}>
            {options.length === 0 && <li className={styles.empty}>No currency matches that.</li>}
            {options.slice(0, 80).map((c, i) => {
              const held = balances?.[c.code] ?? 0;
              return (
                <li key={c.code}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={c.code === value}
                    className={`${styles.option} ${i === cursor ? styles.optionCursor : ''} ${c.code === value ? styles.optionActive : ''}`}
                    onMouseEnter={() => setCursor(i)}
                    onClick={() => pick(c.code)}
                  >
                    <span className={styles.optCode}>{c.code}</span>
                    <span className={styles.optName}>{c.name}</span>
                    {held > 0 && <span className={styles.optHeld}>held</span>}
                    {c.parallel && <span className={styles.optParallel}>parallel</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
