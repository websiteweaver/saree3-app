// The customer's own address book.
//
// A pin on a map gets a captain to the building. It doesn't get him to the
// third floor, past the broken bell, at the door across from the pharmacy —
// and in Lebanon that's most of the trip. So an address is the pin plus the
// detail, saved once and reused.
import { supabase } from './supabase';
import type { ClientAddress } from '@/types/db';

export type AddressDraft = Omit<
  ClientAddress,
  'id' | 'client_id' | 'use_count' | 'last_used_at' | 'created_at'
>;

/** Favourites first, then whatever the customer actually uses. */
export async function listAddresses(clientId: string): Promise<ClientAddress[]> {
  const { data } = await supabase
    .from('client_addresses')
    .select('*')
    .eq('client_id', clientId)
    .order('is_favourite', { ascending: false })
    .order('last_used_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false });
  return (data as ClientAddress[]) ?? [];
}

export async function saveAddress(
  clientId: string,
  draft: AddressDraft,
  id?: string,
): Promise<{ address?: ClientAddress; error?: string }> {
  const row = { ...draft, client_id: clientId };
  const query = id
    ? supabase.from('client_addresses').update(row).eq('id', id).eq('client_id', clientId)
    : supabase.from('client_addresses').insert(row);
  const { data, error } = await query.select('*').single();
  if (error) return { error: error.message };
  return { address: data as ClientAddress };
}

export async function deleteAddress(id: string, clientId: string): Promise<boolean> {
  const { error } = await supabase.from('client_addresses').delete().eq('id', id).eq('client_id', clientId);
  return !error;
}

export async function toggleFavourite(a: ClientAddress): Promise<void> {
  await supabase.from('client_addresses').update({ is_favourite: !a.is_favourite }).eq('id', a.id);
}

/** Counts a use, so the list sorts itself by what the customer really sends to. */
export async function markUsed(id: string): Promise<void> {
  await supabase.rpc('use_client_address', { p_id: id });
}

/** The one line that goes on the order and that the captain reads. */
export function addressLine(a: Pick<ClientAddress, 'address' | 'building' | 'floor' | 'apartment' | 'landmark'>, lang: 'ar' | 'en'): string {
  const w = lang === 'ar'
    ? { b: 'بناية', f: 'طابق', a: 'شقة' }
    : { b: 'Bldg', f: 'Floor', a: 'Apt' };
  return [
    a.address?.trim(),
    a.building?.trim() && `${w.b} ${a.building.trim()}`,
    a.floor?.trim() && `${w.f} ${a.floor.trim()}`,
    a.apartment?.trim() && `${w.a} ${a.apartment.trim()}`,
    a.landmark?.trim(),
  ]
    .filter(Boolean)
    .join(lang === 'ar' ? '، ' : ', ');
}

export const ADDRESS_ICON: Record<ClientAddress['kind'], string> = {
  HOME: '🏠',
  WORK: '🏢',
  OTHER: '📍',
};
