import { useEffect, useRef, useState } from 'react';

/**
 * The call, in a Daily Prebuilt frame. The library is a separate download, fetched only when
 * someone actually joins. The browser will ask for camera and microphone permission itself; the
 * site's headers (frontend/vercel.json) delegate those two only to our own Daily domain.
 */
export function CallFrame({ roomUrl, token }: { roomUrl: string; token: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const state: { destroyed: boolean; frame?: { destroy: () => Promise<void> } } = {
      destroyed: false,
    };
    void (async () => {
      try {
        const { default: Daily } = await import('@daily-co/daily-js');
        if (state.destroyed || !box.current) return;
        const created = Daily.createFrame(box.current, {
          iframeStyle: { width: '100%', height: '70vh', border: '0' },
          showLeaveButton: true,
        });
        state.frame = created;
        await created.join({ url: roomUrl, token });
      } catch {
        setError('The call could not be started. Check camera and microphone permission.');
      }
    })();
    return () => {
      state.destroyed = true;
      void state.frame?.destroy();
    };
  }, [roomUrl, token]);

  return (
    <div>
      {error && <p role="alert">{error}</p>}
      <div ref={box} />
    </div>
  );
}
