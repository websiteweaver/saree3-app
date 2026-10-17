// driver-application — Jotform webhook for the online driver application form.
// Every new application is WhatsApped from the AI number (76) to the team's number
// (app_settings.dispatch_whatsapp, i.e. 81) with the key details and a link to the
// full application with photos. Jotform still emails a copy to appsaree3@gmail.com.
//
// Jotform → Settings → Integrations → WebHooks → paste:
//   https://<project-ref>.supabase.co/functions/v1/driver-application?key=<JOTFORM_WEBHOOK_KEY>
//
// Secrets:
//   JOTFORM_WEBHOOK_KEY      a long random string, also in the webhook URL above (required)
//   JOTFORM_DRIVER_FORM_ID   optional, defaults to the SAREE3 driver form
//   DRIVER_APPS_WHATSAPP     optional, overrides the number that receives the alert (961XXXXXXXX)
import { adminClient, json } from '../_shared/expo-push.ts';
import { sendTemplateLogged } from '../_shared/whatsapp.ts';

const DEFAULT_FORM_ID = '262744996791073';

// Every answer label on the form, so one answer can't run into the next.
// "الاسم الكامل" and "رقم الهاتف" appear twice: the applicant first, then the emergency contact.
const LABELS = [
  'الاسم الكامل', 'تاريخ الميلاد', 'رقم الهاتف', 'الجنسية', 'البريد الإلكتروني', 'صورة شخصية واضحة',
  'نوع رخصة القيادة', 'رقم الرخصة', 'تاريخ انتهاء الرخصة', 'صورة رخصة القيادة', 'صورة الهوية الشخصية', 'صورة الإقامة (إن وجدت)',
  'نوع الدراجة', 'الماركة', 'رقم اللوحة', 'سنة الصنع', 'اللون', 'سعة المحرك (سي سي)', 'صورة الدراجة',
  'الشركات التي عملت معها', 'الوظيفة التي عملت بها', 'الوظيفة السابقة (إن وجدت)',
  'صلة القرابة', 'العنوان', 'أيام العمل', 'ساعات العمل من', 'ساعات العمل إلى', 'أرفق أي مستند إضافي',
  'قرأت الإقرار أعلاه وأوافق عليه، بما فيه أن إدارة سريع غير مسؤولة عن الحوادث وحجز الدراجة', 'التوقيع', 'التاريخ',
];

/**
 * Jotform's "pretty" field looks like "Label:answer, Label:answer, …". Answers can contain
 * commas, so each answer is cut at the start of the next known label rather than at a comma.
 */
function parsePretty(pretty: string) {
  const hits: Array<{ label: string; at: number; start: number }> = [];
  for (const label of new Set(LABELS)) {
    const needle = `${label}:`;
    let i = pretty.indexOf(needle);
    while (i !== -1) {
      if (i === 0 || pretty.slice(i - 2, i) === ', ') hits.push({ label, at: i, start: i + needle.length });
      i = pretty.indexOf(needle, i + 1);
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const out: Record<string, string[]> = {};
  hits.forEach((h, n) => {
    const end = n + 1 < hits.length ? hits[n + 1].at : pretty.length;
    const value = pretty.slice(h.start, end).replace(/,\s*$/, '').trim();
    (out[h.label] ??= []).push(value);
  });
  return out;
}

const short = (s: string | undefined, max = 120) => {
  const v = (s ?? '').replace(/\s+/g, ' ').trim();
  return v.length > max ? v.slice(0, max - 1) + '…' : v;
};
const join = (parts: Array<string | undefined>, sep = ' · ') => parts.map((p) => short(p, 60)).filter(Boolean).join(sep);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });

  const key = Deno.env.get('JOTFORM_WEBHOOK_KEY');
  if (!key || new URL(req.url).searchParams.get('key') !== key) {
    console.warn('driver-application: refused a call without the right key');
    return json({ error: 'unauthorized' }, 401);
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: 'expected form data from Jotform' }, 400);
  }
  const formId = String(form.get('formID') ?? '');
  const expected = Deno.env.get('JOTFORM_DRIVER_FORM_ID') ?? DEFAULT_FORM_ID;
  if (formId !== expected) {
    console.warn(`driver-application: ignored form ${formId}`);
    return json({ skipped: 'other form' });
  }

  const submissionId = String(form.get('submissionID') ?? '');
  const a = parsePretty(String(form.get('pretty') ?? ''));
  const first = (label: string) => a[label]?.[0] ?? '';

  const name = short(first('الاسم الكامل')) || 'بدون اسم';
  const phone = short(first('رقم الهاتف')) || '-';
  const licence = join([first('نوع رخصة القيادة'), first('تاريخ انتهاء الرخصة') && `تنتهي ${first('تاريخ انتهاء الرخصة')}`]) || '-';
  const bike = join([first('نوع الدراجة'), first('الماركة'), first('سنة الصنع'), first('رقم اللوحة') && `لوحة ${first('رقم اللوحة')}`]) || '-';
  const hours = first('ساعات العمل من') || first('ساعات العمل إلى') ? `${first('ساعات العمل من') || '?'}–${first('ساعات العمل إلى') || '?'}` : '';
  const availability = join([first('أيام العمل'), hours]) || '-';
  const link = submissionId ? `https://www.jotform.com/inbox/${formId}/${submissionId}` : `https://www.jotform.com/inbox/${formId}`;

  const supabase = adminClient();
  const { data: settings } = await supabase.from('app_settings').select('dispatch_whatsapp').eq('id', 1).maybeSingle();
  const to = (Deno.env.get('DRIVER_APPS_WHATSAPP') || settings?.dispatch_whatsapp || '96181865658').replace(/\D/g, '');

  // A contact row for the team's number, so the alert shows in Admin → WhatsApp too.
  const { data: contact, error } = await supabase
    .from('contacts')
    .upsert({ phone: to, source: 'whatsapp' }, { onConflict: 'phone', ignoreDuplicates: false })
    .select('id, phone')
    .single();
  if (error || !contact) {
    console.error('driver-application: could not save the team contact', error?.message);
    return json({ error: 'contact' }, 500);
  }

  const r = await sendTemplateLogged(supabase, contact, 'saree3_driver_application', 'ar', [name, phone, licence, bike, availability, link]);
  if (r.error) console.error(`driver-application: WhatsApp to ${to} failed: ${r.error}`);
  else console.log(`driver-application: sent ${submissionId} to ${to}`);

  // Always 200, so Jotform doesn't retry and send the same alert twice.
  return json({ ok: !r.error });
});
