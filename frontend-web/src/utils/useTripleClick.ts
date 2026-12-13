import { useCallback, useRef } from 'react';
import type React from 'react';

const TRIPLE_CLICK_WINDOW_MS = 1500;

export function useTripleClick(onTrigger: () => void) {
  const clicksRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

  const onClick = useCallback(() => {
    const now = Date.now();
    if (now - clicksRef.current.lastAt > TRIPLE_CLICK_WINDOW_MS) {
      clicksRef.current.count = 1;
    } else {
      clicksRef.current.count += 1;
    }
    clicksRef.current.lastAt = now;
    if (clicksRef.current.count >= 3) {
      clicksRef.current.count = 0;
      clicksRef.current.lastAt = 0;
      onTrigger();
    }
  }, [onTrigger]);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.detail > 1) {
      e.preventDefault();
    }
  }, []);

  return { onClick, onMouseDown };
}
