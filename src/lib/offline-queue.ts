// What a captain taps when there's no signal.
//
// Basements, car parks, the road to Saida at the wrong moment — a captain
// presses "delivered", the request fails, and either he taps again later (two
// deliveries recorded) or he forgets (an order stuck as picked up). So every
// step is written to the phone first and sent afterwards, in the order it
// happened, and the server is the one that decides whether a step is allowed.
//
// The queue is safe to replay: advance_order refuses a step that already
// happened, and we treat that refusal as "already done" rather than an error.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { supabase } from './supabase';
import { uploadMedia, type PickedMedia } from './uploads';

const KEY = 'saree3.pending-actions.v1';
/** Errors that mean the step landed (or can never land) — drop it, don't retry forever. */
const SETTLED = [
  'ORDER_NOT_ACTIVE',
  'ORDER_TAKEN',
  'INVALID_STEP',
  'NOT_YOUR_ORDER',
  'NOT_ALLOWED',
  'CANNOT_CANCEL',
];
const MAX_ATTEMPTS = 50;

export type PendingAction = {
  id: string;
  orderId: string;
  step: 'ARRIVED' | 'PICKED_UP' | 'COMPLETED';
  proof?: PickedMedia | null;
  proofName?: 'pickup' | 'dropoff';
  createdAt: number;
  attempts: number;
  lastError?: string;
};

type Listener = (queue: PendingAction[]) => void;
const listeners = new Set<Listener>();
let flushing = false;
let timer: ReturnType<typeof setInterval> | null = null;

async function read(): Promise<PendingAction[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as PendingAction[]) : [];
  } catch {
    return [];
  }
}

async function write(queue: PendingAction[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(queue));
  } catch {
    // A phone with no room left is still better off trying to send.
  }
  listeners.forEach((l) => l(queue));
}

export function onQueueChange(listener: Listener): () => void {
  listeners.add(listener);
  read().then(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function pendingCount(): Promise<number> {
  return (await read()).length;
}

/** Records a step and tries to send it right away. */
export async function queueAdvance(
  orderId: string,
  step: PendingAction['step'],
  proof?: PickedMedia | null,
): Promise<void> {
  const queue = await read();
  queue.push({
    id: `${orderId}:${step}:${Date.now()}`,
    orderId,
    step,
    proof: proof ?? null,
    proofName: step === 'PICKED_UP' ? 'pickup' : step === 'COMPLETED' ? 'dropoff' : undefined,
    createdAt: Date.now(),
    attempts: 0,
  });
  await write(queue);
  flush();
}

/** True when the failure looks like "no signal" rather than "the server said no". */
export function isNetworkish(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('network') ||
    m.includes('fetch') ||
    m.includes('timeout') ||
    m.includes('timed out') ||
    m.includes('connection') ||
    m.includes('offline')
  );
}

/**
 * Sends everything waiting, oldest first, and stops at the first item that
 * can't go yet — so a captain's steps always reach the server in the order he
 * actually did them.
 */
export async function flush(): Promise<{ sent: number; left: number }> {
  if (flushing) return { sent: 0, left: (await read()).length };
  flushing = true;
  let sent = 0;
  try {
    let queue = await read();
    while (queue.length) {
      const item = queue[0];
      try {
        let proofPath: string | null = null;
        if (item.proof) {
          proofPath = await uploadMedia('proofs', item.orderId, item.proofName ?? 'proof', item.proof);
        }
        const { error } = await supabase.rpc('advance_order', {
          p_order_id: item.orderId,
          p_step: item.step,
          p_proof_path: proofPath,
        });
        if (error) throw new Error(error.message);
        queue = queue.slice(1);
        sent += 1;
        await write(queue);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (!isNetworkish(message) && (SETTLED.some((code) => message.includes(code)) || item.attempts + 1 >= MAX_ATTEMPTS)) {
          // The server has ruled on this step, or we've tried long enough.
          // Dropping it keeps the rest of the queue moving.
          queue = queue.slice(1);
          await write(queue);
          continue;
        }
        queue[0] = { ...item, attempts: item.attempts + 1, lastError: message };
        await write(queue);
        break; // still no signal (or a temporary failure) — try again later
      }
    }
    return { sent, left: queue.length };
  } finally {
    flushing = false;
  }
}

/**
 * Keeps trying in the background: whenever the captain comes back to the app,
 * and every half-minute while anything is still waiting.
 */
export function startQueueWorker(): () => void {
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') flush();
  });
  if (!timer) {
    timer = setInterval(async () => {
      if ((await pendingCount()) > 0) flush();
    }, 30_000);
  }
  flush();
  return () => {
    sub.remove();
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}
