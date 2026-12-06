// Phone numbers from anywhere: Lebanon first, then the countries Lebanese families live in.
// Every number is kept as "+<country code><number>" (e.g. +96170123456, +33612345678).
// Old Lebanese numbers typed without a code ("70 123 456", "03 123 456") still read as Lebanon.
import type { Language } from '@/types/db';

export type Country = { iso: string; dial: string; en: string; ar: string; fr: string };

// [iso, dial code, English, Arabic, French]
const LIST: Array<[string, string, string, string, string]> = [
  ['LB', '961', 'Lebanon', 'لبنان', 'Liban'],
  ['AE', '971', 'United Arab Emirates', 'الإمارات', 'Émirats arabes unis'],
  ['SA', '966', 'Saudi Arabia', 'السعودية', 'Arabie saoudite'],
  ['QA', '974', 'Qatar', 'قطر', 'Qatar'],
  ['KW', '965', 'Kuwait', 'الكويت', 'Koweït'],
  ['BH', '973', 'Bahrain', 'البحرين', 'Bahreïn'],
  ['OM', '968', 'Oman', 'عُمان', 'Oman'],
  ['JO', '962', 'Jordan', 'الأردن', 'Jordanie'],
  ['SY', '963', 'Syria', 'سوريا', 'Syrie'],
  ['IQ', '964', 'Iraq', 'العراق', 'Irak'],
  ['PS', '970', 'Palestine', 'فلسطين', 'Palestine'],
  ['EG', '20', 'Egypt', 'مصر', 'Égypte'],
  ['MA', '212', 'Morocco', 'المغرب', 'Maroc'],
  ['DZ', '213', 'Algeria', 'الجزائر', 'Algérie'],
  ['TN', '216', 'Tunisia', 'تونس', 'Tunisie'],
  ['LY', '218', 'Libya', 'ليبيا', 'Libye'],
  ['TR', '90', 'Turkey', 'تركيا', 'Turquie'],
  ['CY', '357', 'Cyprus', 'قبرص', 'Chypre'],
  ['FR', '33', 'France', 'فرنسا', 'France'],
  ['BE', '32', 'Belgium', 'بلجيكا', 'Belgique'],
  ['CH', '41', 'Switzerland', 'سويسرا', 'Suisse'],
  ['DE', '49', 'Germany', 'ألمانيا', 'Allemagne'],
  ['GB', '44', 'United Kingdom', 'بريطانيا', 'Royaume-Uni'],
  ['IE', '353', 'Ireland', 'إيرلندا', 'Irlande'],
  ['NL', '31', 'Netherlands', 'هولندا', 'Pays-Bas'],
  ['SE', '46', 'Sweden', 'السويد', 'Suède'],
  ['NO', '47', 'Norway', 'النروج', 'Norvège'],
  ['DK', '45', 'Denmark', 'الدنمارك', 'Danemark'],
  ['IT', '39', 'Italy', 'إيطاليا', 'Italie'],
  ['ES', '34', 'Spain', 'إسبانيا', 'Espagne'],
  ['PT', '351', 'Portugal', 'البرتغال', 'Portugal'],
  ['GR', '30', 'Greece', 'اليونان', 'Grèce'],
  ['AT', '43', 'Austria', 'النمسا', 'Autriche'],
  ['RO', '40', 'Romania', 'رومانيا', 'Roumanie'],
  ['PL', '48', 'Poland', 'بولندا', 'Pologne'],
  ['RU', '7', 'Russia', 'روسيا', 'Russie'],
  ['UA', '380', 'Ukraine', 'أوكرانيا', 'Ukraine'],
  ['AM', '374', 'Armenia', 'أرمينيا', 'Arménie'],
  ['US', '1', 'United States', 'أميركا', 'États-Unis'],
  ['CA', '1', 'Canada', 'كندا', 'Canada'],
  ['MX', '52', 'Mexico', 'المكسيك', 'Mexique'],
  ['BR', '55', 'Brazil', 'البرازيل', 'Brésil'],
  ['AR', '54', 'Argentina', 'الأرجنتين', 'Argentine'],
  ['VE', '58', 'Venezuela', 'فنزويلا', 'Venezuela'],
  ['CO', '57', 'Colombia', 'كولومبيا', 'Colombie'],
  ['CL', '56', 'Chile', 'تشيلي', 'Chili'],
  ['AU', '61', 'Australia', 'أستراليا', 'Australie'],
  ['NZ', '64', 'New Zealand', 'نيوزيلندا', 'Nouvelle-Zélande'],
  ['NG', '234', 'Nigeria', 'نيجيريا', 'Nigeria'],
  ['CI', '225', 'Ivory Coast', 'ساحل العاج', "Côte d'Ivoire"],
  ['SN', '221', 'Senegal', 'السنغال', 'Sénégal'],
  ['GH', '233', 'Ghana', 'غانا', 'Ghana'],
  ['CM', '237', 'Cameroon', 'الكاميرون', 'Cameroun'],
  ['GA', '241', 'Gabon', 'الغابون', 'Gabon'],
  ['CD', '243', 'DR Congo', 'الكونغو الديمقراطية', 'RD Congo'],
  ['SL', '232', 'Sierra Leone', 'سيراليون', 'Sierra Leone'],
  ['LR', '231', 'Liberia', 'ليبيريا', 'Liberia'],
  ['KE', '254', 'Kenya', 'كينيا', 'Kenya'],
  ['ZA', '27', 'South Africa', 'جنوب أفريقيا', 'Afrique du Sud'],
  ['IN', '91', 'India', 'الهند', 'Inde'],
  ['PH', '63', 'Philippines', 'الفيليبين', 'Philippines'],
  ['CN', '86', 'China', 'الصين', 'Chine'],
  ['JP', '81', 'Japan', 'اليابان', 'Japon'],
];

export const COUNTRIES: Country[] = LIST.map(([iso, dial, en, ar, fr]) => ({ iso, dial, en, ar, fr }));
export const LEBANON = COUNTRIES[0];

export const countryName = (c: Country, lang: Language) => (lang === 'ar' ? c.ar : lang === 'fr' ? c.fr : c.en);

/** The flag emoji of a two-letter country code. */
export const flag = (iso: string) => String.fromCodePoint(...[...iso.toUpperCase()].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));

export const countryByIso = (iso?: string | null) => COUNTRIES.find((c) => c.iso === iso?.toUpperCase()) ?? null;

const digitsOf = (s: string) => s.replace(/\D/g, '');

/** Splits a stored number into its country and the local part the person types. */
export function parsePhone(value: string | null | undefined, fallback: Country = LEBANON): { country: Country; local: string } {
  const raw = (value ?? '').trim();
  if (!raw) return { country: fallback, local: '' };
  const international = raw.startsWith('+') || raw.startsWith('00');
  let d = digitsOf(raw);
  if (raw.startsWith('00')) d = d.slice(2);
  // Plain Lebanese numbers: "70123456", "03123456", or "961…" without the plus.
  if (!international && !(d.startsWith('961') && d.length >= 10)) return { country: LEBANON, local: d.replace(/^0/, '') };
  // The longest matching code wins (+961 before +9…). +1 is the United States unless the fallback is Canada.
  const match = [...COUNTRIES]
    .sort((a, b) => b.dial.length - a.dial.length)
    .find((c) => d.startsWith(c.dial));
  if (!match) return { country: fallback, local: d };
  // "+1 3322067": a Lebanese number (03 322 067) saved with the US code by mistake. US/Canada numbers have 10 digits.
  if (match.dial === '1' && d.length - 1 <= 8) return { country: LEBANON, local: d.slice(1) };
  const country = match.dial === fallback.dial ? fallback : match;
  return { country, local: d.slice(match.dial.length) };
}

/** Country + what the person typed → "+<code><number>" (a leading 0 of the local number is dropped). */
export function joinPhone(country: Country, local: string): string {
  const d = digitsOf(local).replace(/^0+/, '');
  return d ? `+${country.dial}${d}` : '';
}

/** Any number typed anywhere in the app → "+<code><number>". Lebanese numbers without a code get +961. */
export function toE164(input: string | null | undefined): string {
  const { country, local } = parsePhone(input);
  return joinPhone(country, local);
}

/** Long enough to be a real number (Lebanon: 7–8 digits; elsewhere at least 6). */
export function phoneLooksValid(value: string | null | undefined): boolean {
  const { country, local } = parsePhone(value);
  const n = digitsOf(local).length;
  return country.iso === 'LB' ? n >= 7 && n <= 8 : country.dial === '1' ? n === 10 : n >= 6 && n <= 14;
}

/**
 * Keeps a number left-to-right inside Arabic text. Without it, Arabic reorders the
 * groups ("+961 76 358 880" shows as "880 358 76 961+").
 */
export const ltr = (s: string) => (s ? `\u2066${s}\u2069` : s);

/** "+961 70 123 456" for Lebanon, "+33 612345678" elsewhere (always shown left-to-right). */
export function prettyPhone(value: string | null | undefined): string {
  return ltr(prettyPhoneRaw(value));
}

function prettyPhoneRaw(value: string | null | undefined): string {
  const { country, local } = parsePhone(value);
  if (!local) return '';
  if (country.iso === 'LB') {
    const l = local.length === 8 ? `${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5)}` : `${local.slice(0, 1)} ${local.slice(1, 4)} ${local.slice(4)}`;
    return `+961 ${l}`;
  }
  return `+${country.dial} ${local}`;
}
