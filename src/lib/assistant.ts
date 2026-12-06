// Talking to SAREE3: sends what the customer said (voice or text) to the
// `assistant` edge function and gets back a short answer plus one action the
// app performs — usually opening the order screen already filled in.
import { Platform } from 'react-native';
import { router } from 'expo-router';
import type { LatLng } from './geo';
import { supabase } from './supabase';

export type AssistantPlace = { lat: number; lng: number; address: string };
export type AssistantAction =
  | {
      type: 'NEW_ORDER';
      service_type: string;
      pickup: AssistantPlace;
      dropoff: AssistantPlace;
      notes?: string;
      store_name?: string;
      goods_amount?: number;
      goods_currency?: string;
      recipient_name?: string;
      recipient_phone?: string;
    }
  | { type: 'OPEN'; screen: 'orders' | 'home' | 'settings' | 'support' | 'search' | 'place'; order_id?: string; query?: string; restaurant_id?: string };

export type AssistantReply = { transcript?: string | null; reply?: string; action?: AssistantAction | null; error?: string; audio_url?: string | null };

export async function askAssistant(input: {
  text?: string;
  audioUri?: string;
  language: 'ar' | 'en' | 'fr';
  here?: LatLng | null;
  /** Ask the server for a natural-sounding spoken reply (audio_url). */
  speak?: boolean;
  /** The conversation so far (oldest first), so the assistant remembers what was said. */
  history?: { role: 'user' | 'assistant'; text: string }[];
}): Promise<AssistantReply> {
  const { language, here, speak } = input;
  const history = (input.history ?? []).slice(-10);
  try {
    let body: FormData | Record<string, unknown>;
    if (input.audioUri) {
      const form = new FormData();
      if (Platform.OS === 'web') {
        const blob = await (await fetch(input.audioUri)).blob();
        form.append('audio', blob, 'voice.webm');
      } else {
        form.append('audio', { uri: input.audioUri, name: 'voice.m4a', type: 'audio/m4a' } as unknown as Blob);
      }
      form.append('language', language);
      if (speak) form.append('speak', '1');
      if (history.length) form.append('history', JSON.stringify(history));
      if (here) {
        form.append('lat', String(here.latitude));
        form.append('lng', String(here.longitude));
      }
      body = form;
    } else {
      body = { text: input.text ?? '', language, lat: here?.latitude, lng: here?.longitude, speak: !!speak, history };
    }
    const { data, error } = await supabase.functions.invoke('assistant', { body });
    if (error) {
      let code = 'GENERIC';
      try {
        const payload = await (error as { context?: Response })?.context?.json();
        if (payload?.error) code = payload.error;
      } catch {}
      return { error: code };
    }
    return (data ?? {}) as AssistantReply;
  } catch (e) {
    console.warn('assistant', e);
    return { error: 'GENERIC' };
  }
}

/** Performs what the assistant decided: open the order screen, a screen, or support. */
export function runAssistantAction(action: AssistantAction, openSupport: () => void) {
  if (action.type === 'NEW_ORDER') {
    router.push({
      pathname: '/client/new-order',
      params: {
        service: action.service_type,
        pLat: String(action.pickup.lat),
        pLng: String(action.pickup.lng),
        pAddr: action.pickup.address,
        dLat: String(action.dropoff.lat),
        dLng: String(action.dropoff.lng),
        dAddr: action.dropoff.address,
        notes: action.notes ?? '',
        store: action.store_name ?? '',
        goods: action.goods_amount ? String(action.goods_amount) : '',
        gcur: action.goods_currency ?? '',
        rname: action.recipient_name ?? '',
        rphone: action.recipient_phone ?? '',
      },
    });
    return;
  }
  switch (action.screen) {
    case 'orders':
      if (action.order_id) router.push({ pathname: '/client/track/[id]', params: { id: action.order_id } });
      else router.push('/client/orders');
      return;
    case 'settings':
      router.push('/client/settings');
      return;
    case 'search':
      router.push({ pathname: '/client/search', params: action.query ? { q: action.query } : {} });
      return;
    case 'place':
      if (action.restaurant_id) router.push({ pathname: '/client/restaurant/[id]', params: { id: action.restaurant_id } });
      return;
    case 'support':
      openSupport();
      return;
    default:
      router.push('/client');
  }
}
