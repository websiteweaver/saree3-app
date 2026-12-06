import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Restaurant } from '@/types/db';

/** The restaurants the signed-in person runs (restaurant app). Empty for everyone else. */
export function useMyRestaurants(userId: string | undefined) {
  const [places, setPlaces] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!userId) { setPlaces([]); setLoading(false); return; }
    const { data } = await supabase.rpc('my_restaurants');
    setPlaces((data as Restaurant[]) ?? []);
    setLoading(false);
  }, [userId]);
  useEffect(() => { setLoading(true); reload(); }, [reload]);
  return { places, loading, reload };
}

export const REJECT_REASONS = ['soldOut', 'closed', 'busy'] as const;
export const PREP_MINUTES = [10, 15, 20, 30, 45];
