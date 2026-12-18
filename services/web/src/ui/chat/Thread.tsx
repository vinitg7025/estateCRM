'use client';
// A conversation: user messages and assistant turns made of text and cards (prototype msgView).
import { useEffect, useRef } from 'react';
import { cardFor } from '../cards/registry';
import type { Conversation } from '../shell/types';
import { useShell } from '../shell/ShellProvider';

export function Thread({ conversation }: { conversation: Conversation }) {
  const shell = useShell();
  const end = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  // Follow the newest content unless the reader has scrolled up. Answers grow after their turn is added (text streams
  // in, cards load their data), so scrolling only when a turn is added left new answers below the fold.
  const stick = useRef(true);
  const turns = conversation.turns.length;
  useEffect(() => {
    stick.current = true;
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns]);
  useEffect(() => {
    const el = thread.current;
    const scroller = el?.closest<HTMLElement>('.scroll');
    if (!el || !scroller) return;
    const onScroll = () => {
      stick.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
    };
    const grown = new ResizeObserver(() => {
      if (stick.current) end.current?.scrollIntoView({ block: 'end' });
    });
    scroller.addEventListener('scroll', onScroll, { passive: true });
    grown.observe(el);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      grown.disconnect();
    };
  }, []);

  return (
    <div ref={thread} className="thread" aria-live="polite" aria-relevant="additions">
      {conversation.turns.map((t) =>
        t.role === 'user' ? (
          <div key={t.id} className="u-msg">
            <span className="sr-only">You: </span>
            {t.text}
          </div>
        ) : (
          <div key={t.id} className="a-msg">
            <span className="a-ico" aria-hidden="true">
              11
            </span>
            <div className="a-body">
              <span className="sr-only">Assistant:</span>
              {t.blocks.map((b, i) => {
                if (b.type === 'text') return <p key={i}>{b.text}</p>;
                const CardView = cardFor(b.card.kind);
                return (
                  <CardView
                    key={b.card.id}
                    spec={b.card}
                    shell={shell}
                    patch={(props) => shell.patchCard(conversation.id, b.card.id, props)}
                  />
                );
              })}
            </div>
          </div>
        ),
      )}
      <div ref={end} />
    </div>
  );
}
