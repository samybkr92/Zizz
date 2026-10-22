import { useEffect, useRef, useState, type FormEvent } from 'react';
import { API } from '../hooks/useMarket';
import { timeOf } from '../utils/format';
import { IconSend } from './Icons';
import styles from './MarketDesk.module.css';

/**
 * The market desk conversation.
 *
 * Answers come from `/api/assistant`, which computes them from live engine prices and the
 * caller's real balances. A reply may carry an action, rendered as a button that hands the
 * pair and size to the trade panel, so the desk can do the thing it just described.
 */

interface DeskAction {
  type: 'trade' | 'chart';
  from?: string;
  to?: string;
  amount?: number;
  label: string;
}

interface Message {
  sender: 'user' | 'desk';
  text: string;
  at: number;
  action?: DeskAction;
  suggestions?: string[];
}

const OPENING = [
  'This is the Zizz market desk.',
  '',
  'I read your live balances and the current parallel prices, so the numbers I give you are computed from your account as it stands — not canned commentary.',
  '',
  'Ask for a conversion, a rate card, your portfolio, the day\'s movers, or why a street rate sits above the posted bank rate.',
].join('\n');

export default function MarketDesk({
  token, mainCurrency, onAction, pendingPrompt, onPromptConsumed,
}: {
  token: string | null;
  mainCurrency: string;
  onAction: (action: DeskAction) => void;
  /** A question raised from outside the thread, e.g. the context rail. */
  pendingPrompt?: string | null;
  onPromptConsumed?: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([
    {
      sender: 'desk',
      text: OPENING,
      at: Date.now(),
      suggestions: ['Show my portfolio', `Convert 1000 ${mainCurrency} to CHF`, 'Best performers today', 'Why is the street rate higher than the bank?'],
    },
  ]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, thinking]);

  // A prompt from the rail is sent once, then cleared so it cannot re-fire on re-render.
  useEffect(() => {
    if (!pendingPrompt || thinking) return;
    void send(pendingPrompt);
    onPromptConsumed?.();
    // send is stable for this purpose; re-running on it would resend the same question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || thinking) return;
    setMessages(prev => [...prev, { sender: 'user', text: message, at: Date.now() }]);
    setInput('');
    setThinking(true);
    try {
      const r = await fetch(`${API}/api/assistant`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ message }),
      });
      if (!r.ok) throw new Error('desk unavailable');
      const data = await r.json() as { text: string; action?: DeskAction; suggestions?: string[] };
      setMessages(prev => [...prev, { sender: 'desk', text: data.text, at: Date.now(), action: data.action, suggestions: data.suggestions }]);
    } catch {
      setMessages(prev => [...prev, {
        sender: 'desk',
        at: Date.now(),
        text: 'I could not reach the pricing engine, so I will not guess at numbers. Try again once the connection is back.',
      }]);
    } finally {
      setThinking(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  return (
    <div className={styles.desk}>
      <div className={styles.thread}>
        {messages.map((m, i) => (
          <div key={i} className={m.sender === 'user' ? styles.userRow : styles.deskRow}>
            <div className={m.sender === 'user' ? styles.userBubble : styles.deskBubble}>
              <pre className={styles.text}>{m.text}</pre>
              <div className={styles.stamp}>{timeOf(m.at)}</div>
            </div>

            {m.action && (
              <button type="button" className={styles.actionBtn} onClick={() => onAction(m.action!)}>
                {m.action.label}
              </button>
            )}

            {m.suggestions && m.suggestions.length > 0 && (
              <div className={styles.chips}>
                {m.suggestions.map(s => (
                  <button key={s} type="button" className={styles.chip} onClick={() => void send(s)} disabled={thinking}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {thinking && (
          <div className={styles.deskRow}>
            <div className={styles.deskBubble}>
              <span className={styles.typing} aria-label="The desk is working"><span /><span /><span /></span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form className={styles.composer} onSubmit={onSubmit}>
        <input
          className={styles.input}
          placeholder={`Ask the desk — try "convert 2500 ${mainCurrency} to CHF"`}
          value={input}
          onChange={e => setInput(e.target.value)}
          aria-label="Message the market desk"
        />
        <button type="submit" className={styles.sendBtn} disabled={!input.trim() || thinking} aria-label="Send">
          <IconSend size={15} />
        </button>
      </form>
    </div>
  );
}
