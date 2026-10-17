// send-statements — emails each approved shop its monthly statement of account (كشف حساب شهري).
// Runs from pg_cron on the 1st of each month, or manually: POST { "month": "2026-09-01", "merchant_id"?: "…" }.
// Requires secrets: RESEND_API_KEY and STATEMENT_FROM_EMAIL (e.g. "SAREE3 <statements@your-domain>").
import { isServiceCall } from '../_shared/keys.ts';
import { adminClient, json } from '../_shared/expo-push.ts';

const fmt = (n: number) => `${Math.round(n).toLocaleString('en-US')} LBP`;

Deno.serve(async (req) => {
  if (!isServiceCall(req)) return json({ error: 'unauthorized' }, 401);

  const key = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('STATEMENT_FROM_EMAIL');
  if (!key || !from) return json({ error: 'RESEND_API_KEY / STATEMENT_FROM_EMAIL not set' }, 500);

  const body = await req.json().catch(() => ({}));
  const month: string = body.month ?? new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toISOString().slice(0, 10);
  const supabase = adminClient();

  let q = supabase.from('merchants').select('id, business_name, contact_name, email').eq('is_approved', true).not('email', 'is', null);
  if (body.merchant_id) q = q.eq('id', body.merchant_id);
  const { data: merchants } = await q;

  const monthStart = new Date(`${month}T00:00:00+03:00`);
  const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1);
  const label = monthStart.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  let sent = 0;

  for (const m of merchants ?? []) {
    const { data: st } = await supabase.rpc('merchant_statement', { p_merchant_id: m.id, p_month: month }).single();
    if (!st) continue;
    const { data: lines } = await supabase
      .from('orders')
      .select('completed_at, recipient_name, dropoff_address, item_price_amount, item_currency, delivery_fee_lbp, discount_lbp, payment_method')
      .eq('merchant_id', m.id)
      .eq('status', 'COMPLETED')
      .gte('created_at', monthStart.toISOString())
      .lt('created_at', monthEnd.toISOString())
      .order('completed_at');

    const s = st as { deliveries: number; delivery_fees_lbp: number; cash_collected_lbp: number; balance_lbp: number };
    const balanceText = s.balance_lbp >= 0 ? `SAREE3 pays you / سريع بيدفعلك: <b>${fmt(s.balance_lbp)}</b>` : `You pay SAREE3 / إنت بتدفع لسريع: <b>${fmt(-s.balance_lbp)}</b>`;
    const rows = (lines ?? [])
      .map(
        (o) => `<tr><td>${new Date(o.completed_at).toLocaleDateString('en-GB')}</td><td>${o.recipient_name ?? ''}</td><td>${o.dropoff_address ?? ''}</td><td>${o.item_currency === 'USD' ? '$' + o.item_price_amount : fmt(Number(o.item_price_amount))}</td><td>${fmt(Number(o.delivery_fee_lbp) - Number(o.discount_lbp))}</td></tr>`,
      )
      .join('');

    const html = `<div style="font-family:Arial,sans-serif;color:#1B2A4A">
      <h2 style="color:#F05A28">SAREE3 · سريع — Statement of account · كشف حساب</h2>
      <p><b>${m.business_name}</b> · ${label}</p>
      <table cellpadding="6" style="border-collapse:collapse">
        <tr><td>Deliveries / عدد التوصيلات</td><td><b>${s.deliveries}</b></td></tr>
        <tr><td>Delivery fees / أجور التوصيل</td><td><b>${fmt(s.delivery_fees_lbp)}</b></td></tr>
        <tr><td>Cash collected for you / الكاش المقبوض لصالحك</td><td><b>${fmt(s.cash_collected_lbp)}</b></td></tr>
      </table>
      <p style="font-size:18px">${balanceText}</p>
      <table cellpadding="6" border="1" style="border-collapse:collapse;border-color:#ECE6E1;font-size:13px">
        <tr style="background:#FFF7F2"><th>Date</th><th>Customer</th><th>Address</th><th>Invoice</th><th>Fee</th></tr>${rows}
      </table>
      <p style="color:#7C869A;font-size:12px">Questions? WhatsApp +961 81 865 658</p></div>`;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [m.email], subject: `SAREE3 statement · ${m.business_name} · ${label}`, html }),
    });
    if (res.ok) sent++;
  }
  return json({ month, sent });
});
