'use client';

import { useCallback, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

/**
 * Header back arrow: returns to the previous page in this tab's history,
 * falling back to the dashboard when the user landed directly on the page.
 * Also listens for Alt+← anywhere outside a text field.
 * Hidden on the dashboard itself, where there is nowhere useful to go back to.
 */
export default function BackButton() {
  const pathname = usePathname();
  const router = useRouter();

  const goBack = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) router.back();
    else router.push('/dashboard');
  }, [router]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.key !== 'ArrowLeft') return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      event.preventDefault();
      goBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goBack]);

  if (!pathname || pathname === '/dashboard' || pathname === '/') return null;

  return (
    <button
      type="button"
      onClick={goBack}
      title="Go back (Alt+←)"
      aria-label="Go back to the previous page"
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm transition-colors hover:border-brand-200 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
    >
      <ArrowLeft className="h-4.5 w-4.5" aria-hidden="true" />
    </button>
  );
}
