import { useEffect, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';

/** A `<details>` popover of the page header: closes on a click or focus outside and on Escape. */
export function useDetailsMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  const closeMenu = (returnFocus = false) => {
    const menu = ref.current;
    if (menu?.open) menu.open = false;
    setOpen(false);
    if (returnFocus) menu?.querySelector('summary')?.focus();
  };

  useEffect(() => {
    const close = (event: Event) => {
      const menu = ref.current;
      if (!menu?.open || menu.contains(event.target as Node)) return;
      menu.open = false;
      setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, []);

  const menuProps = {
    ref,
    onToggle: (event: SyntheticEvent<HTMLDetailsElement>) => setOpen(event.currentTarget.open),
    onKeyDown: (event: KeyboardEvent<HTMLDetailsElement>) => {
      // Escape closes this menu only, not the chat window under it.
      if (event.key !== 'Escape' || !ref.current?.open) return;
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      closeMenu(true);
    },
  };
  return { open, closeMenu, menuProps };
}
