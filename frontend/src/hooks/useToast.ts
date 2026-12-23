import { useCallback, useEffect, useRef, useState } from 'react';

const TOAST_MS = 3200;

/** A short message that leaves by itself. The caller renders it in an element with `role="status"`. */
export function useToast() {
  const [toast, setToast] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(''), TOAST_MS);
  }, []);
  return { toast, notify };
}
