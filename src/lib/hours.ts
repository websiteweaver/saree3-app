/** Opening hours (Beirut time), as in migration 049. "10:00" → "03:00" means open past midnight. */
type Hours = { opens_at?: string | null; closes_at?: string | null; is_open?: boolean };

const mins = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

function beirutNow(): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Beirut', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const h = Number(p.find((x) => x.type === 'hour')?.value ?? 0) % 24;
  return h * 60 + Number(p.find((x) => x.type === 'minute')?.value ?? 0);
}

export function openNow(r: Hours | null | undefined): boolean {
  if (!r) return true;
  if (r.is_open === false) return false;
  if (!r.opens_at || !r.closes_at) return true;
  const o = mins(r.opens_at), c = mins(r.closes_at), n = beirutNow();
  if (o === c) return true;
  return o < c ? n >= o && n < c : n >= o || n < c;
}

/** "10:00 AM – 3:00 AM", or null when the place has no fixed hours. */
export function hoursLabel(r: Hours | null | undefined, lang: string): string | null {
  if (!r?.opens_at || !r.closes_at) return null;
  const fmt = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    const d = new Date(2000, 0, 1, h, m || 0);
    return d.toLocaleTimeString(lang === 'ar' ? 'ar-LB' : lang === 'fr' ? 'fr-FR' : 'en-US', { hour: 'numeric', minute: '2-digit' });
  };
  return `${fmt(r.opens_at)} – ${fmt(r.closes_at)}`;
}

/** Open now but closing within `within` minutes (default 45). */
export function closingSoon(r: Hours | null | undefined, within = 45): boolean {
  if (!r || !openNow(r) || !r.opens_at || !r.closes_at) return false;
  const o = mins(r.opens_at), c = mins(r.closes_at);
  if (o === c) return false;
  const left = (c - beirutNow() + 1440) % 1440;
  return left > 0 && left <= within;
}

/** Is a place open at this moment of the day (local time)? Used to offer only open slots when pre-ordering. */
export function openAtTime(r: Hours | null | undefined, when: Date): boolean {
  if (!r || r.is_open === false) return false;
  if (!r.opens_at || !r.closes_at) return true;
  const o = mins(r.opens_at), c = mins(r.closes_at), n = when.getHours() * 60 + when.getMinutes();
  if (o === c) return true;
  return o < c ? n >= o && n < c : n >= o || n < c;
}
