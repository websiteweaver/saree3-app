import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { beirutToday, onTodaysMenu } from '@/lib/restaurants';
import { supabase } from '@/lib/supabase';
import type { MenuItem, Restaurant } from '@/types/db';

/**
 * One cart, one restaurant at a time (the captain does a single pickup).
 * Kept on the phone, so it survives closing the app.
 */
export type CartPlace = Pick<Restaurant, 'id' | 'name' | 'name_ar' | 'lat' | 'lng' | 'address' | 'logo_path' | 'updated_at' | 'opens_at' | 'closes_at' | 'is_open'>;
export type CartLine = Pick<MenuItem, 'id' | 'name' | 'name_en' | 'category' | 'price_lbp' | 'image_path'> & { qty: number };
export type IfUnavailable = 'CALL' | 'REPLACE' | 'REMOVE';

type CartState = { place: CartPlace | null; lines: CartLine[]; note: string; ifUnavailable: IfUnavailable };
const EMPTY: CartState = { place: null, lines: [], note: '', ifUnavailable: 'CALL' };
const KEY = 'saree3.cart.v1';

type Ctx = CartState & {
  count: number;
  total: number;
  qtyOf: (itemId: string) => number;
  /** false = the cart holds another restaurant's items (ask before clearing). */
  add: (place: CartPlace, item: MenuItem, by?: number) => boolean;
  setQty: (itemId: string, qty: number) => void;
  setNote: (note: string) => void;
  setIfUnavailable: (v: IfUnavailable) => void;
  /** Replaces the whole cart (order again). */
  fill: (place: CartPlace, lines: CartLine[], note?: string) => void;
  clear: () => void;
};

const CartContext = createContext<Ctx | null>(null);

const lineFrom = (item: MenuItem, qty: number): CartLine => ({
  id: item.id, name: item.name, name_en: item.name_en, category: item.category,
  price_lbp: Number(item.price_lbp), image_path: item.image_path, qty,
});
const placeFrom = (p: CartPlace): CartPlace => ({
  id: p.id, name: p.name, name_ar: p.name_ar, lat: p.lat, lng: p.lng, address: p.address, logo_path: p.logo_path, updated_at: p.updated_at,
  opens_at: p.opens_at, closes_at: p.closes_at, is_open: p.is_open,
});

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CartState>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const current = useRef(state);
  current.current = state;

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then(async (raw) => {
        if (!raw) return;
        const saved = { ...EMPTY, ...(JSON.parse(raw) as CartState) };
        // A cart kept from another day may hold yesterday's daily dishes: keep only what's on the menu now.
        if (saved.lines.length) {
          const [{ data, error }, today] = await Promise.all([
            supabase.from('menu_items').select('id, daily, available_on, next_available_on').in('id', saved.lines.map((l) => l.id)),
            beirutToday(),
          ]);
          if (!error && data) {
            const still = new Set(data.filter((d) => onTodaysMenu(d, today)).map((d) => d.id));
            saved.lines = saved.lines.filter((l) => still.has(l.id));
            if (!saved.lines.length) saved.place = null;
          }
        }
        setState(saved);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (loaded) AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
  }, [state, loaded]);

  const add = useCallback((place: CartPlace, item: MenuItem, by = 1) => {
    const now = current.current;
    if (now.place && now.place.id !== place.id && now.lines.length) return false;
    setState((s) => {
      if (s.place && s.place.id !== place.id && s.lines.length) return s;
      const have = s.lines.find((l) => l.id === item.id);
      const qty = Math.max(0, Math.min(20, (have?.qty ?? 0) + by));
      const lines = have
        ? s.lines.map((l) => (l.id === item.id ? { ...l, qty } : l)).filter((l) => l.qty > 0)
        : qty > 0 ? [...s.lines, lineFrom(item, qty)] : s.lines;
      return { ...s, place: lines.length ? placeFrom(place) : null, lines };
    });
    return true;
  }, []);

  const setQty = useCallback((itemId: string, qty: number) => {
    setState((s) => {
      const lines = s.lines
        .map((l) => (l.id === itemId ? { ...l, qty: Math.max(0, Math.min(20, qty)) } : l))
        .filter((l) => l.qty > 0);
      return lines.length ? { ...s, lines } : { ...EMPTY, ifUnavailable: s.ifUnavailable };
    });
  }, []);

  const value = useMemo<Ctx>(() => ({
    ...state,
    count: state.lines.reduce((n, l) => n + l.qty, 0),
    total: state.lines.reduce((n, l) => n + l.qty * Number(l.price_lbp), 0),
    qtyOf: (id) => state.lines.find((l) => l.id === id)?.qty ?? 0,
    add,
    setQty,
    setNote: (note) => setState((s) => ({ ...s, note })),
    setIfUnavailable: (ifUnavailable) => setState((s) => ({ ...s, ifUnavailable })),
    fill: (place, lines, note = '') => setState((s) => ({ ...s, place: placeFrom(place), lines, note })),
    clear: () => setState((s) => ({ ...EMPTY, ifUnavailable: s.ifUnavailable })),
  }), [state, add, setQty]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart outside CartProvider');
  return ctx;
}

/**
 * The order notes the captain reads at the counter, always in Arabic so they
 * match the restaurant's menu: "2× كريسبي (سندويش) — 700,000 ل.ل".
 */
export function cartNotes(lines: CartLine[], extra: string) {
  const out = lines.map((l) => {
    const sameName = lines.filter((x) => x.name === l.name).length > 1;
    const label = sameName ? `${l.name} (${l.category})` : l.name;
    return `${l.qty}× ${label} — ${(l.qty * Number(l.price_lbp)).toLocaleString('en-US')} ل.ل`;
  });
  return [...out, extra.trim() ? `ملاحظة: ${extra.trim()}` : ''].filter(Boolean).join('\n');
}

/** What the order row keeps, so "order again" can rebuild the cart from today's menu. */
export const cartItemsJson = (lines: CartLine[]) =>
  lines.map((l) => ({ id: l.id, qty: l.qty, name: l.name, price_lbp: Number(l.price_lbp) }));
