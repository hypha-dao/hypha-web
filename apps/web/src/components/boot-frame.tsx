'use client';

import { useEffect, useState } from 'react';

/**
 * Server-rendered brand frame. The bar is CSS-only and stops short of full,
 * because the overlay leaves as soon as this shell hydrates.
 */
export function BootFrame({ label }: { label: string }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setVisible(false));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 28,
        background: '#f7f6f3',
        color: '#1c1917',
      }}
    >
      <img
        src="/brand/hypha-logo-black.png"
        alt=""
        width={132}
        height={36}
        style={{ width: 132, height: 'auto' }}
      />
      <p
        style={{
          margin: 0,
          fontSize: 15,
          letterSpacing: '0.04em',
          fontFamily: 'inherit',
        }}
      >
        {label}
      </p>
      <div
        style={{
          width: 168,
          height: 2,
          borderRadius: 999,
          background: 'rgba(28, 25, 23, 0.12)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: 0,
            borderRadius: 999,
            background: '#1c1917',
            animation: 'hypha-boot-bar 1.1s ease-out forwards',
          }}
        />
      </div>
      <style>{`@keyframes hypha-boot-bar{from{width:0}to{width:42%}}`}</style>
    </div>
  );
}
