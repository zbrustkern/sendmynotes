import type { CheckoutPriceComponents } from './checkout-promotion';

export type CheckoutOfferSource = { code: string; reference?: never } | { reference: string; code?: never };
export type CheckoutPromotionPreview = {
  valid: boolean;
  code?: string;
  type?: 'PERCENTAGE' | 'FIXED_AMOUNT';
  value?: number;
  isFree?: boolean;
  price?: CheckoutPriceComponents;
  reason?: string;
  error?: string;
  requiresExchange?: boolean;
};
export type SecondCardMode = 'offer' | 'baseline';
export function activeSecondCardMode(): SecondCardMode | undefined {
  if (typeof window === 'undefined') return;
  try {
    const mode = window.sessionStorage.getItem('smn_second_card_active');
    return mode === 'offer' || mode === 'baseline' ? mode : undefined;
  } catch { return undefined; }
}
export type CheckoutActor = { uid: string; getIdToken(): Promise<string> } | null;

export async function checkoutActorToken(actor: CheckoutActor) {
  if (!actor) return null;
  const token = await actor.getIdToken();
  if (!token) throw new Error("Your account could not be verified. Please try again.");
  return token;
}

// Receipt access uses its own checkout capability. A failed account lookup can
// still read the receipt, but must not request private restart or prefill.
export async function privateReceiptHeaders(actor: CheckoutActor, viewToken: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'x-view-token': viewToken };
  try {
    const token = await checkoutActorToken(actor);
    if (token) headers.Authorization = `Bearer ${token}`;
    headers['x-checkout-restart'] = '1';
  } catch { /* Read the receipt with its existing capability. */ }
  return headers;
}

export type DiscoveryResult = SecondCardMode | 'absent' | 'unavailable';

// The time limit includes Firebase token acquisition and reading the response body.
export async function discoverSecondCardSession(actor: CheckoutActor, signal: AbortSignal): Promise<DiscoveryResult> {
  const token = await checkoutActorToken(actor);
  signal.throwIfAborted();
  const response = await fetch('/api/second-card/session', {
    method: 'GET', cache: 'no-store', credentials: 'same-origin', signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) return 'unavailable';
  const data = await response.json();
  if (data?.eligible === false) return 'absent';
  return data?.eligible === true && (data.mode === 'baseline' || data.mode === 'offer') && data.expiresAt > Date.now()
    ? data.mode : 'unavailable';
}

export function resolveSecondCardPrice(discovery: DiscoveryResult, hint: SecondCardMode | undefined, resume: boolean) {
  // A reserved grant is hidden from discovery. Re-submit the exact selected mode
  // to the existing checkout, which verifies its actor, reservation and amount.
  if (resume && hint) return { mode: hint };
  if (hint === 'offer' && discovery !== 'offer') return { message: "We couldn’t confirm your $2 thank-you." };
  if (discovery === 'unavailable') return { mode: hint === 'baseline' ? 'baseline' as const : undefined };
  return { mode: discovery === 'absent' ? undefined : discovery };
}

export type CheckoutPriceInput = { secondCard?: SecondCardMode } & ({ country: string | null; addressDeferred?: boolean } | {
  workflow: 'multisend'; recipients: { id: string; country: string | null }[];
});

declare global {
  interface Window { smnLinkedOffer?: Promise<string | null> }
}

export async function exchangePromotion(code: string): Promise<string | null> {
  const response = await fetch('/api/discount/exchange', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, referrerPolicy: 'no-referrer', body: JSON.stringify({ code }),
  });
  if (!response.ok) return null;
  const result = await response.json();
  return typeof result.reference === 'string' ? result.reference : null;
}

export async function previewCheckoutPromotion(basket: CheckoutPriceInput, source?: CheckoutOfferSource, authToken?: string | null) {
  const read = async (offer?: CheckoutOfferSource): Promise<CheckoutPromotionPreview> => {
    const response = await fetch('/api/discount/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
      referrerPolicy: 'no-referrer',
      body: JSON.stringify({ action: 'price', ...basket, ...offer }),
    });
    return response.json();
  };
  const initial = await read(source);
  if (initial.requiresExchange && source?.code) {
    const reference = await exchangePromotion(source.code);
    if (reference) {
      const exchanged: CheckoutOfferSource = { reference };
      return { result: await read(exchanged), source: exchanged };
    }
    return { result: initial, source: undefined };
  }
  return { result: initial, source };
}
