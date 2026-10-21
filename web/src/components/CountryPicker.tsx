import { useEffect, useMemo, useRef, useState } from 'react';
import { COUNTRIES, type CountryInfo } from '../data/countries';
import styles from './CountryPicker.module.css';

interface CountryPickerProps {
  value: string;
  onChange: (countryName: string) => void;
  id?: string;
  error?: boolean;
}

export default function CountryPicker({ value, onChange, id = 'country-picker', error }: CountryPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const selectedCountry = useMemo(() => {
    return COUNTRIES.find(c => c.name === value) ?? COUNTRIES[0];
  }, [value]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.currency.toLowerCase().includes(q) ||
      c.currencyName.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    } else {
      setQuery('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const selectCountry = (c: CountryInfo) => {
    onChange(c.name);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor(prev => (prev + 1 < matches.length ? prev + 1 : prev));
      scrollCursorIntoView(cursor + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor(prev => (prev - 1 >= 0 ? prev - 1 : 0));
      scrollCursorIntoView(cursor - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (matches[cursor]) {
        selectCountry(matches[cursor]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  const scrollCursorIntoView = (index: number) => {
    if (!listRef.current) return;
    const items = listRef.current.children;
    if (items[index]) {
      (items[index] as HTMLElement).scrollIntoView({ block: 'nearest' });
    }
  };

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <button
        type="button"
        id={id}
        className={`${styles.trigger} ${error ? styles.triggerError : ''}`}
        onClick={() => setOpen(prev => !prev)}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className={styles.countryName}>{selectedCountry.name}</span>
        <span className={styles.currencyBadge}>{selectedCountry.currency}</span>
        <span className={`${styles.caret} ${open ? styles.caretUp : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div className={styles.popover}>
          <div className={styles.searchBox}>
            <input
              ref={inputRef}
              type="text"
              className={styles.searchInput}
              placeholder="Type country or currency (e.g. France, USD, Dinar)..."
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              aria-label="Filter countries"
            />
          </div>

          <ul className={styles.list} ref={listRef} role="listbox" tabIndex={-1}>
            {matches.length === 0 ? (
              <li className={styles.empty}>No matching country found</li>
            ) : (
              matches.map((c, idx) => {
                const isSelected = c.name === selectedCountry.name;
                const isCursor = idx === cursor;
                return (
                  <li
                    key={c.code}
                    role="option"
                    aria-selected={isSelected}
                    className={`${styles.option} ${isCursor ? styles.optionCursor : ''} ${isSelected ? styles.optionSelected : ''}`}
                    onClick={() => selectCountry(c)}
                    onMouseEnter={() => setCursor(idx)}
                  >
                    <span className={styles.optName}>{c.name}</span>
                    <span className={styles.optCurrency}>{c.currency}</span>
                    <span className={styles.optSymbol}>{c.symbol}</span>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
