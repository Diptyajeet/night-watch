'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Keeps an open page current: once a minute, and only while someone can see it. */
export function Refresh() {
  const router = useRouter();
  useEffect(() => {
    const visible = () => document.visibilityState === 'visible' && router.refresh();
    const timer = setInterval(visible, 60_000);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [router]);
  return null;
}
