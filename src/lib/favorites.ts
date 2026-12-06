import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import type { Favorite, MenuItem, Restaurant } from '@/types/db';
import { supabase } from './supabase';

export type FavoriteRow = Favorite & { restaurants: Restaurant | null; menu_items: (MenuItem & { restaurants: Restaurant | null }) | null };

/** The customer's hearts, reloaded each time the screen comes back into view. */
export function useFavorites(clientId: string | undefined) {
  const [rows, setRows] = useState<Favorite[]>([]);

  const load = useCallback(async () => {
    if (!clientId) return;
    const { data } = await supabase.from('favorites').select('*').eq('client_id', clientId);
    setRows((data as Favorite[]) ?? []);
  }, [clientId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const isFav = (target: { restaurantId?: string; itemId?: string }) =>
    rows.some((r) => (target.restaurantId ? r.restaurant_id === target.restaurantId : r.menu_item_id === target.itemId));

  const toggle = async (target: { restaurantId?: string; itemId?: string }) => {
    if (!clientId) return;
    const have = rows.find((r) => (target.restaurantId ? r.restaurant_id === target.restaurantId : r.menu_item_id === target.itemId));
    if (have) {
      setRows((r) => r.filter((x) => x.id !== have.id));
      await supabase.from('favorites').delete().eq('id', have.id);
    } else {
      const { data } = await supabase
        .from('favorites')
        .insert({ restaurant_id: target.restaurantId ?? null, menu_item_id: target.itemId ?? null })
        .select('*')
        .single();
      if (data) setRows((r) => [...r, data as Favorite]);
    }
  };

  return { rows, isFav, toggle, reload: load };
}

/** Hearts with the restaurant or dish attached, newest first (favourites screen). */
export async function listFavoriteDetails(clientId: string) {
  const { data } = await supabase
    .from('favorites')
    .select('*, restaurants(*), menu_items(*, restaurants(*))')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });
  return (data as FavoriteRow[]) ?? [];
}
