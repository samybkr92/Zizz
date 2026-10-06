import { Link } from 'react-router-dom';
import styles from './Logo.module.css';

/**
 * The Zizz mark: a Z struck through with a horizontal bar.
 *
 * Currency glyphs are letterforms with a stroke through them — the pound, yen, won, naira,
 * rupee and franc all follow the convention. Striking the Z the same way states what the
 * platform is before a word is read, and it stays legible down to a 16px favicon because
 * the whole mark is three straight strokes.
 *
 * The geometry is drawn as one filled outline rather than strokes so it scales without
 * hinting artefacts, and it inherits `currentColor` so the same file serves white-on-black
 * and black-on-white without a second asset.
 */

const Z_OUTLINE = 'M5 4 H31 V8 L14.5 32 H31 V36 H5 V32 L21.5 8 H5 Z';

export function LogoMark({ size = 24, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={(size * 40) / 36}
      viewBox="0 0 36 40"
      fill="currentColor"
      role={title ? 'img' : 'presentation'}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={styles.mark}
    >
      {title && <title>{title}</title>}
      <path d={Z_OUTLINE} />
      {/* The strike extends past the letterform on both sides, as currency bars do. */}
      <rect x="2" y="18.9" width="32" height="2.4" />
    </svg>
  );
}

/** The mark reversed out of a solid tile, for dense contexts like the sidebar rail. */
export function LogoTile({ size = 34, title }: { size?: number; title?: string }) {
  return (
    <span className={styles.tile} style={{ width: size, height: size, borderRadius: size * 0.26 }}>
      <LogoMark size={size * 0.56} title={title} />
    </span>
  );
}

/** Mark plus wordmark. Renders as a link to `to`, or as plain text when `to` is omitted. */
export function LogoLockup({
  to, size = 21, className = '',
}: {
  to?: string;
  size?: number;
  className?: string;
}) {
  const content = (
    <>
      <LogoMark size={size} />
      <span className={styles.wordmark}>ZIZZ</span>
    </>
  );
  return to
    ? <Link to={to} className={`${styles.lockup} ${className}`} aria-label="Zizz home">{content}</Link>
    : <span className={`${styles.lockup} ${className}`}>{content}</span>;
}
