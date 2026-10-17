import type { Language } from '@/types/db';

export const DEFAULT_USD_RATE = 89500;

/** 300000 → "300,000 ل.ل" / "300,000 LBP" (Western digits read best on price tags in Lebanon). */
export function formatLbp(amount: number | null | undefined, lang: Language = 'ar'): string {
  const n = Math.round(Number(amount ?? 0));
  const digits = n.toLocaleString('en-US');
  return lang === 'ar' ? `${digits} ل.ل` : `${digits} LBP`;
}

/** Goods value as typed: "$30" or "300,000 ل.ل". */
export function formatGoods(amount: number | null | undefined, currency: 'LBP' | 'USD', lang: Language = 'ar'): string {
  const n = Number(amount ?? 0);
  return currency === 'USD' ? `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : formatLbp(n, lang);
}

export function formatUsd(amountLbp: number | null | undefined, rate = DEFAULT_USD_RATE): string {
  return `≈ $${(Number(amountLbp ?? 0) / rate).toFixed(2)}`;
}

export function formatKm(km: number | null | undefined, lang: Language = 'ar'): string {
  const v = Number(km ?? 0).toFixed(1);
  return lang === 'ar' ? `${v} كم` : `${v} km`;
}

export function formatTime(iso: string | null | undefined, lang: Language = 'ar'): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-LB' : 'en-LB', {
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short',
  });
}

/** Normalises Lebanese numbers to E.164: "03 123 456" / "81865658" → "+9613123456" / "+96181865658". */
export function toLebanesePhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.startsWith('961')) return `+${digits}`;
  const local = digits.startsWith('0') ? digits.slice(1) : digits;
  return `+961${local}`;
}
