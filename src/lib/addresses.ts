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
export function addressLine(a: Pick<ClientAddress, 'address' | 'building' | 'floor' | 'apartment' | 'landmark'>, lang: 'ar' | 'en' | 'fr'): string {
  const w = lang === 'ar'
    ? { b: 'بناية', f: 'طابق', a: 'شقة' }
    : lang === 'fr'
      ? { b: 'Imm.', f: 'Étage', a: 'Appt' }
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

// ---------------------------------------------------------------------------
// The detail typed on an order, and remembering it for next time
// ---------------------------------------------------------------------------

/** What the customer types on the order for one end of the trip. */
export type AddressParts = {
  street: string;
  building: string;
  floor: string;
  apartment: string;
  landmark: string;
};

export const emptyParts = (street = ''): AddressParts => ({ street, building: '', floor: '', apartment: '', landmark: '' });

/** A placeholder typed as a value ("Building", "bldg", "-", "مبنى") is treated as empty, so the
 *  app asks for the real one instead of sending the captain to "Building". */
const GENERIC = /^(building|bldg|bld|the building|floor|flat|apt|apartment|n\/?a|none|no|x+|-+|\.+|test|مبنى|بناية|بنايه|البناية|طابق|شقة|لا|لا يوجد)$/i;
export const realPart = (v: string | null | undefined) => {
  const t = (v ?? '').trim();
  return GENERIC.test(t) ? '' : t;
};

export function partsFromSaved(a: ClientAddress): AddressParts {
  return {
    street: a.address ?? '',
    building: realPart(a.building),
    floor: realPart(a.floor),
    apartment: realPart(a.apartment),
    landmark: realPart(a.landmark),
  };
}

/** The line written on the order: "Bliss St، بناية Salam، طابق 3، شقة 5، قبال الصيدلية". */
export function partsLine(p: AddressParts, lang: 'ar' | 'en' | 'fr'): string {
  return addressLine({ address: p.street, building: p.building, floor: p.floor, apartment: p.apartment, landmark: p.landmark }, lang);
}

const metres = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const r = 6371000;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(x));
};

/** A saved place within ~40 m of this pin (the same building), if the customer has one. */
export function nearestSaved(list: ClientAddress[], lat: number, lng: number, maxMetres = 40): ClientAddress | null {
  let best: ClientAddress | null = null;
  let bestD = maxMetres;
  for (const a of list) {
    const d = metres(lat, lng, Number(a.lat), Number(a.lng));
    if (d <= bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

/**
 * After an order: keep this address in the customer's places so the next order
 * is one tap. Same building as a saved place → refresh it; otherwise add it.
 * Never blocks or fails the order.
 */
export async function rememberAddress(
  clientId: string,
  parts: AddressParts,
  lat: number,
  lng: number,
  recipient?: { name?: string | null; phone?: string | null },
): Promise<void> {
  try {
    if (!parts.street.trim()) return;
    const list = await listAddresses(clientId);
    const same = nearestSaved(list, lat, lng);
    const detail = {
      address: parts.street.trim(),
      building: realPart(parts.building) || null,
      floor: realPart(parts.floor) || null,
      apartment: realPart(parts.apartment) || null,
      landmark: realPart(parts.landmark) || null,
      ...(recipient?.name ? { recipient_name: recipient.name.trim() } : {}),
      ...(recipient?.phone ? { recipient_phone: recipient.phone.trim() } : {}),
    };
    if (same) {
      await supabase.from('client_addresses').update(detail).eq('id', same.id).eq('client_id', clientId);
      await markUsed(same.id);
      return;
    }
    const title = [parts.street.trim().split('،')[0].split(',')[0], parts.building.trim()].filter(Boolean).join(' · ').slice(0, 40);
    const { data } = await supabase
      .from('client_addresses')
      .insert({ client_id: clientId, title, kind: 'OTHER', lat, lng, ...detail })
      .select('id')
      .single();
    if (data?.id) await markUsed(data.id);
  } catch {
    // remembering is a convenience; the order already went through
  }
}
