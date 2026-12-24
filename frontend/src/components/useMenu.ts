import { useEffect, useRef, useState } from 'react';

/** A collapsible menu: Escape closes it and puts the focus back on the button that opened it. */
export function useMenu() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return {
    open,
    toggle,
    close: () => {
      setOpen(false);
    },
    flip: () => {
      setOpen((value) => !value);
    },
  };
}
