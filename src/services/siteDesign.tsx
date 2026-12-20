import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { API_ROOT, isNativeApp } from './platform';

export type SiteDesign = 'classic' | 'minimal';
type CheckoutStatus = 'creating' | 'open' | 'processing' | 'expired' | 'failed' | 'paid' | null;
// free: Plus je privremeno besplatan svima (i bez prijave)
type DesignAccess = { unlocked: boolean; free?: boolean; checkoutEnabled: boolean; checkoutStatus: CheckoutStatus };
const standardAccess: DesignAccess = { unlocked: false, checkoutEnabled: false, checkoutStatus: null };
const review = import.meta.env.MODE === 'review';

function key(userId: string | null) {
  return `transitly-design:${userId ?? 'guest'}`;
}

function useDesignState() {
  const { user, loading } = useAuth();
  const [access, setAccess] = useState<DesignAccess>(standardAccess);
  const [checkedUser, setCheckedUser] = useState<string | null>(null);
  const [chosen, setChosen] = useState<SiteDesign>('classic');
  const [preview, setPreview] = useState(() => {
    if (!review) return false;
    const requested = new URLSearchParams(location.search).get('design');
    if (requested === 'minimal' || requested === 'classic') {
      try { sessionStorage.setItem('transitly-review-design', requested); } catch { /* review can run without storage */ }
      return requested === 'minimal';
    }
    try { return sessionStorage.getItem('transitly-review-design') === 'minimal'; } catch { return false; }
  });

  useEffect(() => {
    if (loading) return;
    const controller = new AbortController();
    const id = user?.id ?? null;
    setAccess(standardAccess);
    setCheckedUser(null);
    setChosen('classic');
    try { setChosen(localStorage.getItem(key(id)) === 'minimal' ? 'minimal' : 'classic'); } catch { /* storage unavailable */ }
    const returning = new URLSearchParams(location.search).get('design-purchase') === 'complete';
    let interval: number | undefined;
    let refreshing = false;
    const stopPolling = () => window.clearInterval(interval);
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const confirm = returning ? '?confirm=1' : '';
        const response = await fetch(`${API_ROOT}/auth/design-access${confirm}`, { credentials: 'include', signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Design access unavailable');
        const result: DesignAccess = await response.json();
        if (!controller.signal.aborted) {
          setAccess(result);
          setCheckedUser(id);
          if (result.unlocked || result.checkoutStatus === 'expired' || result.checkoutStatus === 'failed') stopPolling();
        }
      } catch {
        // Retain the last verified entitlement for this account during a temporary outage.
      } finally {
        refreshing = false;
      }
    };
    // Checkout may finish just before Stripe's webhook reaches the server.
    if (id && returning) interval = window.setInterval(refresh, 5000);
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      stopPolling();
      window.removeEventListener('focus', refresh);
    };
  }, [user?.id, loading]);

  const unlocked = checkedUser === (user?.id ?? null) && access.unlocked && (!!user || !!access.free);
  const design: SiteDesign = preview || (unlocked && chosen === 'minimal') ? 'minimal' : 'classic';

  useEffect(() => {
    document.documentElement.classList.toggle('ui-min', design === 'minimal');
    return () => document.documentElement.classList.remove('ui-min');
  }, [design]);

  function selectDesign(next: SiteDesign) {
    if (next === 'minimal' && !unlocked && !review) return;
    if (review && !unlocked) {
      setPreview(next === 'minimal');
      try { sessionStorage.setItem('transitly-review-design', next); } catch { /* review can run without storage */ }
      return;
    }
    setPreview(false);
    setChosen(next);
    try { localStorage.setItem(key(user?.id ?? null), next); } catch { /* selection applies for this visit */ }
  }

  return { design, unlocked, free: !!access.free, checkoutEnabled: access.checkoutEnabled, checkoutStatus: access.checkoutStatus, review, selectDesign };
}

const SiteDesignContext = createContext<ReturnType<typeof useDesignState> | null>(null);

export function SiteDesignProvider({ children }: { children: ReactNode }) {
  const appearance = useDesignState();
  return <SiteDesignContext.Provider value={appearance}>{children}</SiteDesignContext.Provider>;
}

export function useSiteDesign() {
  const appearance = useContext(SiteDesignContext);
  if (!appearance) throw new Error('useSiteDesign requires SiteDesignProvider');
  return appearance;
}

export async function beginDesignCheckout() {
  if (isNativeApp()) throw new Error('Checkout is available on the website.');
  const response = await fetch(`${API_ROOT}/auth/design-checkout`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}'
  });
  const result = await response.json();
  if (!response.ok) throw new Error('Checkout unavailable');
  if (result.unlocked) { window.location.reload(); return; }
  const url = new URL(result.url);
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') throw new Error('Invalid checkout URL');
  window.location.assign(url.href);
}
