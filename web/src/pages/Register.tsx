import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { COUNTRIES, findCountry, getStartingBalanceInCurrency } from '../data/countries';
import { CURRENCY_TABLE } from '../data/currencies';
import { amount as fmtAmount, num, rate as fmtRate } from '../utils/format';
import { LogoTile } from '../components/Logo';
import styles from './Auth.module.css';

/**
 * Account creation.
 *
 * The country determines the currency the account is denominated in and therefore the
 * starting credit, so the converted figure is shown live as the selection changes. The list
 * is filterable because 202 options in a bare select is not usable.
 */
export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState('Algeria');
  const [countryFilter, setCountryFilter] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  const visibleCountries = useMemo(() => {
    const q = countryFilter.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.currency.toLowerCase().includes(q) ||
      c.currencyName.toLowerCase().includes(q));
  }, [countryFilter]);

  const info = useMemo(() => findCountry(country) ?? COUNTRIES[0], [country]);
  const startingBalance = useMemo(() => getStartingBalanceInCurrency(info.currency), [info]);
  const meta = CURRENCY_TABLE[info.currency];

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) { setError('Enter your name.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (!findCountry(country)) { setError('That country is not available on Zizz.'); return; }

    setPending(true);
    try {
      await register(name.trim(), email, password, country);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.formWrap}>
        <Link to="/" className={styles.backLink}>Back</Link>

        <div className={styles.formCard}>
          <div className={styles.formHeader}>
            <LogoTile size={46} title="Zizz" />
            <h1 className={styles.formTitle}>Create account</h1>
            <p className={styles.formSub}>Parallel-market currency exchange</p>
          </div>

          {error && <div className={styles.errorBanner} role="alert">{error}</div>}

          <form onSubmit={handleSubmit} className={styles.form}>
            <div className={styles.field}>
              <label htmlFor="reg-name">Full name</label>
              <input id="reg-name" className="input" type="text" placeholder="Your full name"
                value={name} onChange={e => setName(e.target.value)} required autoComplete="name" />
            </div>

            <div className={styles.field}>
              <label htmlFor="reg-email">Email</label>
              <input id="reg-email" className="input" type="email" placeholder="you@domain.com"
                value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" />
            </div>

            <div className={styles.field}>
              <label htmlFor="reg-password">Password</label>
              <input id="reg-password" className="input" type="password" placeholder="At least 8 characters"
                value={password} onChange={e => setPassword(e.target.value)} required
                autoComplete="new-password" minLength={8} />
            </div>

            <div className={styles.field}>
              <label htmlFor="reg-country">Country of residence</label>
              <input
                className={styles.countryFilter}
                type="text"
                placeholder="Filter by country or currency"
                value={countryFilter}
                onChange={e => setCountryFilter(e.target.value)}
                aria-label="Filter the country list"
              />
              <select
                id="reg-country"
                className={styles.select}
                value={visibleCountries.some(c => c.name === country) ? country : ''}
                onChange={e => { if (e.target.value) setCountry(e.target.value); }}
                size={1}
                required
              >
                {!visibleCountries.some(c => c.name === country) && (
                  <option value="">{visibleCountries.length} match — pick one</option>
                )}
                {visibleCountries.map(c => (
                  <option key={c.code} value={c.name}>{c.name} — {c.currency}</option>
                ))}
              </select>
              {visibleCountries.length === 0 && (
                <p className={styles.fieldNote}>No country matches that filter.</p>
              )}
            </div>

            <div className={styles.startingBalance}>
              <span>
                Starting credit{' '}
                <strong>{fmtAmount(startingBalance, info.currency)} {info.currency}</strong>
              </span>
              <span className={styles.balanceRate}>
                {info.currency === 'DZD'
                  ? `${num(100000, 0)} DZD at the Square Port-Saïd street rate of 228 DA per USD`
                  : `${num(100000, 0)} DZD of street purchasing power, converted at the parallel rate of ${fmtRate(info.dzdRate)} DA per ${info.currency}`}
                {meta?.parallel && info.currency !== 'DZD'
                  ? ' — this currency has an active parallel market, so that is the street rate, not the bank rate'
                  : ''}
              </span>
            </div>

            <button type="submit" className="btn btn-primary w-full" disabled={pending} style={{ marginTop: 4 }}>
              {pending ? <span className="spinner" /> : null}
              {pending ? 'Creating account' : 'Create account'}
            </button>
          </form>

          <p className={styles.switchLink}>
            Already have an account? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
