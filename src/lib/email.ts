/**
 * An email address as typed on a phone, cleaned so the server accepts it.
 * Arabic keyboards slip in invisible direction marks (U+200E/U+200F and friends),
 * zero-width characters, spaces, Arabic-Indic digits or a full-width "@",
 * and Supabase then answers "Unable to validate email address: invalid format".
 */
export function cleanEmail(raw: string): string {
  return raw
    .normalize('NFKC') // full-width ＠ and letters → plain ones
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s­؜​-‏‪-‮⁠-⁩﻿]/g, '')
    .replace(/[.,،]+$/, '') // a full stop the keyboard added at the end
    .toLowerCase();
}

export const emailLooksValid = (raw: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(cleanEmail(raw));
