import type { Language } from '@/types/db';

export const DEFAULT_USD_RATE = 89500;

// Today's rate, from Admin → Pricing (AuthProvider sets it when the settings load).
let usdRate = DEFAULT_USD_RATE;
export function setUsdRate(rate: number | null | undefined) {
  if (rate && rate > 0) usdRate = Number(rate);
}

/** 3 → "$3", 3.35 → "$3.35". */
export function formatDollars(usd: number): string {
  const cents = Math.round(usd * 100);
  // LRM marks keep "$" in front of the digits inside right-to-left (Arabic) text.
  const body = cents % 100 === 0 ? (cents / 100).toLocaleString('en-US') : (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `\u200E$${body}\u200E`;
}

/** Just the Lebanese pounds: "268,500 ل.ل" / "268,500 L.L". */
export function formatLL(amount: number | null | undefined, lang: Language = 'ar'): string {
  const digits = Math.round(Number(amount ?? 0)).toLocaleString('en-US');
  return lang === 'ar' ? `${digits} ل.ل` : `${digits} L.L`;
}

/**
 * Every price in the app, in both currencies: 268500 → "$3 · 268,500 ل.ل".
 * Amounts are kept in LBP; the dollars use today's rate. Western digits read
 * best on price tags in Lebanon.
 */
export function formatLbp(amount: number | null | undefined, lang: Language = 'ar'): string {
  const n = Math.round(Number(amount ?? 0));
  return `${formatDollars(n / usdRate)} · ${formatLL(n, lang)}`;
}

/** Goods value as typed: "$30" or "300,000 ل.ل". */
export function formatGoods(amount: number | null | undefined, currency: 'LBP' | 'USD', lang: Language = 'ar'): string {
  const n = Number(amount ?? 0);
  return currency === 'USD' ? `${formatDollars(n)} · ${formatLL(n * usdRate, lang)}` : formatLbp(n, lang);
}

export function formatUsd(amountLbp: number | null | undefined, rate = usdRate): string {
  return formatDollars(Number(amountLbp ?? 0) / rate);
}

export function formatKm(km: number | null | undefined, lang: Language = 'ar'): string {
  const v = Number(km ?? 0).toFixed(1);
  return lang === 'ar' ? `${v} كم` : `${v} km`;
}

export function formatTime(iso: string | null | undefined, lang: Language = 'ar'): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-LB' : lang === 'fr' ? 'fr-LB' : 'en-LB', {
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
  });
}

/** Normalises Lebanese numbers to E.164: "03 123 456" / "81865658" → "+9613123456" / "+96181865658". */
export function toLebanesePhone(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  // Numbers from other countries come in as "+33…" or "0033…": keep them as they are.
  if (trimmed.startsWith('+')) return `+${digits}`;
  if (trimmed.startsWith('00')) return `+${digits.slice(2)}`;
  if (digits.startsWith('961')) return `+${digits}`;
  const local = digits.startsWith('0') ? digits.slice(1) : digits;
  return `+961${local}`;
}
