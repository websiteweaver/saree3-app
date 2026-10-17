import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
const here = new URL('.', import.meta.url).pathname;
const M = here + '../migrations/';
const db = new PGlite();
const strip = (s) => s.replace(/create extension[^;]*;/gi, '');
await db.exec(fs.readFileSync(here + 'supabase-stubs.sql', 'utf8'));
for (const f of fs.readdirSync(M).sort()) { await db.exec(strip(fs.readFileSync(M + f, 'utf8'))); console.log('applied', f); }
await db.exec(`grant all on all tables in schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant all on storage.objects to authenticated; grant execute on all functions in schema public to service_role;`);

const C='11111111-1111-1111-1111-111111111111', D='22222222-2222-2222-2222-222222222222', A='33333333-3333-3333-3333-333333333333', X='44444444-4444-4444-4444-444444444444';
async function as(uid, role, sql, params=[]) {
  await db.exec('reset role');
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)`, [uid ?? '', role]);
  await db.exec(`set role ${role === 'service_role' ? 'service_role' : 'authenticated'}`);
  try { return (await db.query(sql, params)).rows; }
  catch (e) { return { error: e.message }; }
  finally { await db.exec('reset role'); }
}
const log = (l, v) => console.log(l, JSON.stringify(v));
await db.exec(`insert into auth.users (id, phone) values ('${C}','96170000001'),('${D}','96170000002'),('${A}','96170000003'),('${X}','96170000004')`);
log('profiles', (await db.query('select id, role from public.profiles')).rows.length);
log('admin promote', await as(null,'service_role',`update public.profiles set role='admin' where id='${A}' returning role`));
log('client self-promote (should fail)', await as(C,'authenticated',`update public.profiles set role='admin' where id='${C}'`));

// quotes (Hamra pickup)
const H=[33.8959,35.4823];
const dests = { achrafieh:[33.8880,35.5200], hazmieh:[33.8550,35.5400], jounieh:[33.9810,35.6180], saida:[33.5570,35.3720], tripoli:[34.4367,35.8497], zahle:[33.8460,35.9020] };
for (const [k,[la,ln]] of Object.entries(dests)) {
  const r = await as(C,'authenticated',`select delivery_fee_lbp, driver_payout_lbp, commission_lbp, distance_km, pickup_region, dropoff_region, total_usd from public.quote_order('PICKUP_DROPOFF',$1,$2,$3,$4)`,[H[0],H[1],la,ln]);
  log('quote hamra→'+k, r);
}

// driver applies, goes online before approval (fail), admin approves
log('driver apply', await as(D,'authenticated',`insert into public.drivers (id, vehicle_type, plate_number, is_approved, wallet_balance_lbp) values ('${D}','motorcycle','AA 3798', true, 999999999) returning is_approved, wallet_balance_lbp, credit_limit_lbp`));
log('online before approval (fail)', await as(D,'authenticated',`update public.drivers set is_online=true where id='${D}'`));
log('admin approve', await as(A,'authenticated',`select is_approved, credit_limit_lbp from public.admin_set_driver('${D}', true, null, null)`));
log('driver role', (await db.query(`select role from public.profiles where id='${D}'`)).rows);
log('online in hamra', await as(D,'authenticated',`update public.drivers set is_online=true, current_lat=33.8962, current_lng=35.4830 where id='${D}' returning is_online, current_zone_id`));
log('driver self wallet hack (fail)', await as(D,'authenticated',`update public.drivers set wallet_balance_lbp=5 where id='${D}'`));

// order 1
const o1 = await as(C,'authenticated',`insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,package_notes,recipient_name,recipient_phone,item_price_amount,payment_method, delivery_fee_lbp) values ('PICKUP_DROPOFF','Hamra St',33.8959,35.4823,'Achrafieh',33.8880,35.5200,'keys','Rami','70123456',0,'CASH', 1) returning id, delivery_fee_lbp, discount_lbp, total_lbp, pickup_zone_id, status`);
log('order1', o1);
const id1 = o1[0].id;
log('dispatch webhook fired', (await db.query('select url from net.calls')).rows);
log('nearby', await as(null,'service_role',`select * from public.nearby_drivers('${id1}', 2)`));
log('other client sees order1 (expect [])', await as(X,'authenticated',`select id from public.orders where id='${id1}'`));
log('accept without offer (fail)', await as(D,'authenticated',`select status from public.accept_order('${id1}')`));
await as(null,'service_role',`insert into public.order_offers (order_id, driver_id, distance_km, same_zone) values ('${id1}','${D}',0.1,true)`);
log('driver sees offered order', await as(D,'authenticated',`select id from public.orders where id='${id1}'`));
log('accept', await as(D,'authenticated',`select status from public.accept_order('${id1}')`));
log('client sees driver location', await as(C,'authenticated',`select current_lat, current_zone_id from public.drivers`));
log('arrived', await as(D,'authenticated',`select status, arrived_at is not null a from public.advance_order('${id1}','ARRIVED')`));
log('pickup w/o proof (fail)', await as(D,'authenticated',`select status from public.advance_order('${id1}','PICKED_UP')`));
log('pickup', await as(D,'authenticated',`select status from public.advance_order('${id1}','PICKED_UP','${id1}/pickup.jpg')`));
log('complete', await as(D,'authenticated',`select status, payment_status from public.advance_order('${id1}','COMPLETED','${id1}/dropoff.jpg')`));
log('wallet after cash order', await as(D,'authenticated',`select wallet_balance_lbp from public.drivers where id='${D}'`));
log('status notify calls', (await db.query(`select count(*) from net.calls where url like '%notify-status'`)).rows);
log('rate+tip', await as(C,'authenticated',`select rating, tip_lbp, total_lbp from public.rate_order('${id1}',5,'fast!',50000)`));
log('driver rating', (await db.query(`select rating_avg, rating_count, wallet_balance_lbp from public.drivers`)).rows);

// order 2 → second free, pay by Whish
log('quote 2nd', await as(C,'authenticated',`select delivery_fee_lbp, discount_lbp, discount_reason, total_lbp from public.quote_order('PICKUP_DROPOFF',33.8959,35.4823,33.8550,35.5400)`));
const o2 = await as(C,'authenticated',`insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,package_notes,recipient_name,recipient_phone,item_price_amount,item_currency,payment_method,payer_wallet_phone) values ('PICKUP_DROPOFF','Hamra',33.8959,35.4823,'Hazmieh',33.8550,35.5400,'bag','Maya','03123456',30,'USD','WHISH','70999888') returning id, delivery_fee_lbp, discount_lbp, discount_reason, item_price_lbp, total_lbp, payment_status, payer_wallet_phone`);
log('order2', o2);
const id2=o2[0].id;
await as(null,'service_role',`insert into public.order_offers (order_id, driver_id) values ('${id2}','${D}')`);
await as(D,'authenticated',`select public.accept_order('${id2}')`);
await as(D,'authenticated',`select public.advance_order('${id2}','PICKED_UP','p')`);
log('complete2', await as(D,'authenticated',`select status from public.advance_order('${id2}','COMPLETED','d')`));
log('wallet after free whish order', (await db.query(`select wallet_balance_lbp from public.drivers`)).rows);
log('3rd quote not free', await as(C,'authenticated',`select discount_lbp from public.quote_order('URGENT',33.8959,35.4823,33.8550,35.5400)`));

// promo
await as(A,'authenticated',`insert into public.promo_codes (code, discount_type, discount_value) values ('SAREE3','PERCENT',50)`);
log('promo quote', await as(C,'authenticated',`select delivery_fee_lbp, discount_lbp, discount_reason, promo_error from public.quote_order('URGENT',33.8959,35.4823,33.9810,35.6180,0,'LBP','saree3')`));

// store order cash beyond credit → not dispatched to D
const o3 = await as(C,'authenticated',`insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,store_name,package_notes,recipient_name,recipient_phone,item_price_amount,payment_method) values ('STORE_ORDER','Spinneys Hamra',33.8959,35.4823,'Verdun',33.8860,35.4830,'Spinneys','groceries','Rami','70123456',20000000,'CASH') returning id, item_price_lbp, delivery_fee_lbp, total_lbp`);
log('store order', o3);
log('nearby for big cash store order (expect [])', await as(null,'service_role',`select * from public.nearby_drivers('${o3[0].id}', 5)`));

// credit limit block
log('big debt adj', await as(A,'authenticated',`select public.apply_wallet_tx('${D}', null, 'ADJUSTMENT', -9000000)`));
log('debt via admin settlement neg', await as(A,'authenticated',`select is_blocked, block_reason, wallet_balance_lbp from public.admin_record_settlement('${D}', -9000000, 'test payout')`));
log('settle back', await as(A,'authenticated',`select is_blocked, block_reason, wallet_balance_lbp from public.admin_record_settlement('${D}', 9500000, 'cash handed')`));
log('report', await as(A,'authenticated',`select * from public.daily_report`));
log('report as client (own only)', await as(C,'authenticated',`select completed_orders from public.daily_report`));
log('storage receipt insert other folder (fail)', await as(C,'authenticated',`insert into storage.objects (bucket_id, name) values ('receipts','${X}/r.jpg')`));
log('storage receipt insert own', await as(C,'authenticated',`insert into storage.objects (bucket_id, name) values ('receipts','${C}/r.jpg') returning name`));
log('push over limit', await as(A,'authenticated',`select is_blocked, block_reason, wallet_balance_lbp from public.admin_record_settlement('${D}', -9800000, 'advance')`));
log('online while blocked (fail)', await as(D,'authenticated',`update public.drivers set is_online=true where id='${D}'`));
log('manual block', await as(A,'authenticated',`select is_blocked, block_reason from public.admin_set_driver('${D}', null, true, null)`));
log('manual unblock', await as(A,'authenticated',`select is_blocked, block_reason from public.admin_set_driver('${D}', null, false, 20000000)`));
// required fields
log('missing recipient (fail)', await as(X,'authenticated',`insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,package_notes,payment_method) values ('PICKUP_DROPOFF','a',33.8959,35.4823,'b',33.8880,35.5200,'keys','CASH')`));
log('whish without payer phone (fail)', await as(X,'authenticated',`insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,package_notes,recipient_name,recipient_phone,item_price_amount,payment_method) values ('URGENT','a',33.8959,35.4823,'b',33.8880,35.5200,'keys','R','70123456',0,'OMT')`));
log('urgent quote beirut', await as(X,'authenticated',`select delivery_fee_lbp, item_price_lbp, total_lbp from public.quote_order('URGENT',33.8959,35.4823,33.8880,35.5200,25,'USD')`));
// account deletion
log('blocker for client (none expected)', await as(C,'authenticated',`select public.account_deletion_blocker() b`));
log('blocker for driver with wallet', await as(D,'authenticated',`select public.account_deletion_blocker() b`));
await db.exec(`delete from auth.users where id='${C}'`);
log('orders kept after client deleted (client_id null)', (await db.query(`select count(*) n, count(client_id) with_client from public.orders`)).rows);
log('web deletion request as anon', await as(null,'anon',`insert into public.deletion_requests (phone_number) values ('+96170123456')`));

// ===== merchants & sign-up types =====
const SHOP='55555555-5555-5555-5555-555555555555', D2='66666666-6666-6666-6666-666666666666';
await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1,'orders@pizzahamra.com',$2),($3,'driver2@gmail.com',$4)`,
  [SHOP, JSON.stringify({account_type:'company',business_name:'Pizza Hamra',contact_name:'Toni',phone_number:'+96171000001',address:'Hamra Main St',lat:'33.8957',lng:'35.4820'}),
   D2, JSON.stringify({account_type:'driver',full_name:'Driver Two',vehicle_type:'car',plate_number:'B 1'})]);
log('signup roles', (await db.query(`select p.role, p.email, p.phone_number, m.email m_email, m.business_name, m.zone_id, m.is_approved, d.vehicle_type, d.is_approved d_ok from public.profiles p left join public.merchants m on m.id=p.id left join public.drivers d on d.id=p.id where p.id in ('${SHOP}','${D2}') order by p.role`)).rows);
log('admin role via metadata blocked', (await db.query(`insert into auth.users (id, phone, raw_user_meta_data) values ('77777777-7777-7777-7777-777777777777','9617',$1) returning id`,[JSON.stringify({account_type:'admin'})]), (await db.query(`select role from public.profiles where id='77777777-7777-7777-7777-777777777777'`)).rows));
const shopOrder = `insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,recipient_name,recipient_phone,item_price_amount,item_currency,payment_method) values ('PICKUP_DROPOFF','Pizza Hamra',33.8957,35.4820,'Verdun',33.8860,35.4830,'Customer A','70111222',12,'USD','WHISH') returning billing_mode, merchant_id is not null has_m, payment_method, delivery_fee_lbp, item_price_lbp, total_lbp, package_notes`;
log('shop order before approval (fail)', await as(SHOP,'authenticated',shopOrder));
log('self-approve shop (fail)', await as(SHOP,'authenticated',`update public.merchants set is_approved=true where id='${SHOP}'`));
log('admin approves shop w/ fee 250k', await as(A,'authenticated',`select is_approved, delivery_fee_override_lbp from public.admin_set_merchant('${SHOP}', true, 250000)`));
const so = await as(SHOP,'authenticated',shopOrder.replace("returning","returning id,"));
log('shop order', so);
// deliver it with driver D (unblock + free him first)
await as(A,'authenticated',`select public.admin_set_driver('${D}', null, false, 50000000)`);
await as(A,'authenticated',`select public.admin_record_settlement('${D}', 10000000, 'reset')`);
await db.exec(`update public.orders set status='CANCELLED' where driver_id='${D}' and status in ('ASSIGNED','PICKED_UP')`);
await as(D,'authenticated',`update public.drivers set is_online=true, current_lat=33.8962, current_lng=35.4830 where id='${D}'`);
await as(null,'service_role',`insert into public.order_offers (order_id, driver_id) values ('${so[0].id}','${D}')`);
log('driver accepts shop order', await as(D,'authenticated',`select status from public.accept_order('${so[0].id}')`));
const w0=(await db.query(`select wallet_balance_lbp w from public.drivers where id='${D}'`)).rows[0].w;
await as(D,'authenticated',`select public.advance_order('${so[0].id}','PICKED_UP','p')`);
await as(D,'authenticated',`select public.advance_order('${so[0].id}','COMPLETED','d')`);
const w1=(await db.query(`select wallet_balance_lbp w from public.drivers where id='${D}'`)).rows[0].w;
log('driver wallet delta for shop cash order (payout 190k − invoice 1,074,000)', Number(w1)-Number(w0));
log('driver logs a shop order at the counter', await as(D,'authenticated',`select status, billing_mode, logged_by_driver, delivery_fee_lbp, total_lbp from public.driver_log_merchant_order('${SHOP}','Raouche',33.8890,35.4700,'Customer B','70333444',0,'LBP','2 pizzas prepaid')`));
log('statement as shop', await as(SHOP,'authenticated',`select deliveries, delivery_fees_lbp, cash_collected_lbp, balance_lbp from public.merchant_statement('${SHOP}', current_date)`));
log('statement as other user (fail)', await as(X,'authenticated',`select * from public.merchant_statement('${SHOP}', current_date)`));
log('admin all statements', await as(A,'authenticated',`select business_name, deliveries, balance_lbp from public.admin_merchant_statements(current_date)`));

// ===== WhatsApp: private numbers, contacts, consent, relay, public tracking =====
log('normalize phones', (await db.query(`select public.normalize_lb_phone('03 123 456') a, public.normalize_lb_phone('+961 70 358 880') b, public.normalize_lb_phone('0096176358880') c, public.normalize_lb_phone('70358880') d, public.normalize_lb_phone('123') e`)).rows);
log('shop order row is masked', await as(SHOP,'authenticated',`select recipient_phone, payer_wallet_phone from public.orders where id='${so[0].id}'`));
log('shop reads real recipient number', await as(SHOP,'authenticated',`select recipient_phone, recipient_contact_id is not null has_contact from public.order_private where order_id='${so[0].id}'`));
log('driver reads order_private (expect [])', await as(D,'authenticated',`select * from public.order_private where order_id='${so[0].id}'`));
log('driver reads shop profile (expect [])', await as(D,'authenticated',`select phone_number from public.profiles where id='${SHOP}'`));
log('recipient saved as contact (no marketing)', (await db.query(`select phone, name, source, marketing_opt_in, orders_received from public.contacts where phone='96170123456'`)).rows);
const live = (await db.query(`select id, tracking_token from public.orders where logged_by_driver order by created_at desc limit 1`)).rows[0];
log('order_people as driver', await as(D,'authenticated',`select client_name, shop_name from public.order_people('${live.id}')`));
log('order_people as stranger (expect [])', await as(X,'authenticated',`select * from public.order_people('${live.id}')`));
log('captain sends quick message', await as(D,'authenticated',`select sender, body, quick_key from public.send_order_message('${live.id}','وصلت، أنا تحت البناية','ARRIVED_DROPOFF')`));
log('relay webhook fired', (await db.query(`select count(*) n from net.calls where url like '%order-chat'`)).rows);
log('stranger sends message (fail)', await as(X,'authenticated',`select * from public.send_order_message('${live.id}','hi')`));
log('shop reads the thread', await as(SHOP,'authenticated',`select sender, body from public.order_messages where order_id='${live.id}'`));
log('driver inserts directly (fail)', await as(D,'authenticated',`insert into public.order_messages (order_id, sender, body) values ('${live.id}','recipient','fake')`));
log('public tracking (anon)', await as(null,'anon',`select status, sender_name, captain_name, dropoff_zone_en, cash_due_lbp from public.public_track('${live.tracking_token}')`));
log('public tracking wrong token (expect [])', await as(null,'anon',`select status from public.public_track(gen_random_uuid())`));
await as(D,'authenticated',`select public.advance_order('${live.id}','PICKED_UP','p')`);
log('wa-notify webhook on status change', (await db.query(`select body->>'status' s from net.calls where url like '%wa-notify' order by 1`)).rows);
log('client opts in from app', await as(X,'authenticated',`update public.profiles set phone_number='70 000 004', whatsapp_offers=true where id='${X}' returning whatsapp_offers`));
log('contact after app opt-in', (await db.query(`select phone, source, marketing_opt_in, marketing_opt_in_source from public.contacts where profile_id='${X}'`)).rows);
log('audience after opt-in', await as(A,'authenticated',`select opted_in from public.marketing_audience_count()`));
await as(X,'authenticated',`update public.profiles set whatsapp_offers=false where id='${X}'`);
log('contact after app opt-out', (await db.query(`select marketing_opt_in from public.contacts where profile_id='${X}'`)).rows);
log('audience as admin', await as(A,'authenticated',`select * from public.marketing_audience_count()`));
log('audience as client (expect [])', await as(X,'authenticated',`select * from public.marketing_audience_count()`));
log('client reads contacts table (own only)', await as(X,'authenticated',`select count(*) n from public.contacts`));
// ---- urgent moto ride: no goods, no recipient, no parcel photos, motorcycles only ----
const ride = await as(X,'authenticated',`insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,item_price_amount,item_currency,recipient_name,recipient_phone,payment_method) values ('URGENT','Hamra',33.8959,35.4823,'AUB',33.9000,35.4800,50,'USD','Ignored','70999999','CASH') returning id, package_notes, recipient_name, recipient_phone, item_price_lbp, delivery_fee_lbp, total_lbp`);
log('ride insert (no recipient, goods ignored)', ride);
log('ride private row has no recipient', (await db.query(`select recipient_phone, recipient_contact_id from public.order_private where order_id='${ride[0]?.id}'`)).rows);
log('ride contact not created (expect 0)', (await db.query(`select count(*) n from public.contacts where phone='96170999999'`)).rows);
log('ride quote ignores goods', await as(X,'authenticated',`select item_price_lbp, total_lbp = delivery_fee_lbp - discount_lbp as fare_only from public.quote_order('URGENT',33.8959,35.4823,33.9000,35.4800,50,'USD')`));
log('shop books a ride (fail)', await as(SHOP,'authenticated',`insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,payment_method) values ('URGENT','a',33.8959,35.4823,'b',33.8880,35.5200,'CASH')`));
log('ride filter in nearby_drivers', (await db.query(`select position('vehicle_type = ''motorcycle''' in pg_get_functiondef('public.nearby_drivers(uuid,numeric)'::regprocedure)) > 0 ok`)).rows);
log('ride proof skip in advance_order', (await db.query(`select position('service_type <> ''URGENT''' in pg_get_functiondef('public.advance_order(uuid,text,text)'::regprocedure)) > 0 ok`)).rows);
await as(null,'service_role',`update public.orders set status='COMPLETED' where driver_id='${D}' and status in ('ASSIGNED','PICKED_UP')`);
log('prep D', await as(null,'service_role',`update public.drivers set is_online=true, is_blocked=false, current_lat=33.8959, current_lng=35.4823, last_seen_at=now() where id='${D}' returning vehicle_type`));
log('prep D2', await as(null,'service_role',`update public.drivers set is_approved=true, is_online=true, current_lat=33.8959, current_lng=35.4823, last_seen_at=now() where id='${D2}' returning vehicle_type`));
log('ride offered to motorcycle only', (await db.query(`select d.vehicle_type from public.nearby_drivers('${ride[0]?.id}', 5) n join public.drivers d on d.id=n.driver_id`)).rows);
log('offer', await as(null,'service_role',`insert into public.order_offers (order_id, driver_id, distance_km, same_zone, round, expires_at) values ('${ride[0]?.id}','${D}',0.1,false,0,now()+interval '1 minute') returning response`));
log('ride accept', await as(D,'authenticated',`select status from public.accept_order('${ride[0]?.id}')`));
log('ride passenger on board without photo', await as(D,'authenticated',`select status from public.advance_order('${ride[0]?.id}','PICKED_UP')`));
log('ride complete without photo', await as(D,'authenticated',`select status, payment_status from public.advance_order('${ride[0]?.id}','COMPLETED')`));

// ---- booking on WhatsApp (text / voice notes) for people without the app ----
const G='99999999-9999-4999-8999-999999999999';
await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${G}','96171234567@whatsapp.saree3.local','{"full_name":"Abu Karim","phone_number":"96171234567","account_type":"client"}')`);
const gc = (await db.query(`select id, profile_id, source from public.contacts where phone='96171234567'`)).rows;
log('guest account linked to WhatsApp contact', gc);
const cid = gc[0].id;
const pin = (await db.query(`insert into public.wa_messages (contact_id, direction, author, kind, body, lat, lng) values (${cid},'in','contact','location','Hamra, Bliss St',33.8962,35.4800) returning id`)).rows[0].id;
await as(null,'service_role',`update public.drivers set is_online=true, is_blocked=false, current_lat=33.8970, current_lng=35.4850, last_seen_at=now() where id='${D}'`);
const wq = await as(null,'service_role',`select id, delivery_fee_lbp, total_lbp, total_usd, pickup_exact, dropoff_exact, pickup_region, dropoff_region, captains_nearby, eta_minutes from public.wa_quote(${cid}, '${G}', 'PICKUP_DROPOFF', '{"pin_message_id": ${pin}, "details":"Bldg Salam, 3rd floor"}', '{"zone_id":"achrafieh","details":"Sassine square, near the bank"}', 0, 'LBP')`);
log('wa quote hamra pin → achrafieh (same as app: 300000)', wq);
log('wa quote from another number (fail)', await as(null,'service_role',`select id from public.wa_quote(${cid}+999, '${G}', 'PICKUP_DROPOFF', '{"pin_message_id": ${pin}}', '{"zone_id":"achrafieh"}')`));
log('wa quote unknown area (fail)', await as(null,'service_role',`select id from public.wa_quote(${cid}, '${G}', 'PICKUP_DROPOFF', '{"zone_id":"mars"}', '{"zone_id":"achrafieh"}')`));
log('app user calls wa_quote (fail)', await as(C,'authenticated',`select id from public.wa_quote(${cid}, '${G}', 'PICKUP_DROPOFF', '{"zone_id":"hamra"}', '{"zone_id":"achrafieh"}')`));
const calls0 = (await db.query(`select count(*)::int n from net.calls where url like '%dispatch-order'`)).rows[0].n;
const wb = await as(null,'service_role',`select id, client_id, booked_via, booked_contact_id, status, delivery_fee_lbp, total_lbp, pickup_address, dropoff_address, recipient_phone, payment_method from public.wa_book(${cid}, ${wq[0]?.id}, '{"package_notes":"envelope","recipient_name":"Abu Karim","recipient_phone":"96171234567","payment_method":"CASH"}')`);
log('wa book', wb);
log('wa order dispatched', (await db.query(`select count(*)::int - ${calls0} n from net.calls where url like '%dispatch-order'`)).rows);
log('wa order recipient = the WhatsApp customer', (await db.query(`select p.recipient_contact_id = ${cid} ok from public.order_private p where order_id='${wb[0]?.id}'`)).rows);
log('book same quote twice (fail)', await as(null,'service_role',`select id from public.wa_book(${cid}, ${wq[0]?.id}, '{"package_notes":"x","recipient_name":"a","recipient_phone":"70111222"}')`));
const wq2 = await as(null,'service_role',`select id, delivery_fee_lbp, dropoff_region from public.wa_quote(${cid}, '${G}', 'URGENT', '{"pin_message_id": ${pin}}', '{"zone_id":"jounieh"}')`);
log('wa ride quote to jounieh (area only)', wq2);
log('book outside Beirut without pin (fail PIN_REQUIRED)', await as(null,'service_role',`select id from public.wa_book(${cid}, ${wq2[0]?.id}, '{}')`));
const pin2 = (await db.query(`insert into public.wa_messages (contact_id, direction, kind, body, lat, lng) values (${cid},'in','location','📍',33.9800,35.6170) returning id`)).rows[0].id;
const wq3 = await as(null,'service_role',`select id, delivery_fee_lbp from public.wa_quote(${cid}, '${G}', 'URGENT', '{"pin_message_id": ${pin}}', '{"pin_message_id": ${pin2}}')`);
const wr = await as(null,'service_role',`select service_type, recipient_name, item_price_lbp, payment_method, payer_wallet_phone, booked_via from public.wa_book(${cid}, ${wq3[0]?.id}, '{"payment_method":"WHISH"}')`);
log('wa ride booked with pins, Whish from the WhatsApp number', [wq3, wr]);
log('expired quote (fail)', await (async () => { await db.exec(`update public.wa_quotes set expires_at = now() - interval '1 minute' where id=${wq2[0]?.id}`); return as(null,'service_role',`select id from public.wa_book(${cid}, ${wq2[0]?.id}, '{}')`); })());
log('app client cannot fake a WhatsApp booking', await as(X,'authenticated',`insert into public.orders (service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,package_notes,recipient_name,recipient_phone,payment_method,booked_via,booked_contact_id) values ('PICKUP_DROPOFF','a',33.8959,35.4823,'b',33.8880,35.5200,'x','R','70123456','CASH','whatsapp',${cid}) returning booked_via, booked_contact_id`));
const wq4 = await as(null,'service_role',`select id from public.wa_quote(${cid}, '${G}', 'PICKUP_DROPOFF', '{"zone_id":"hamra"}', '{"zone_id":"verdun"}')`);
log('4th open WhatsApp order (fail TOO_MANY_OPEN_ORDERS after 2 open + 1 more)', await (async () => {
  const a = await as(null,'service_role',`select status from public.wa_book(${cid}, ${wq4[0]?.id}, '{"package_notes":"x","recipient_name":"a","recipient_phone":"70111222"}')`);
  const q5 = await as(null,'service_role',`select id from public.wa_quote(${cid}, '${G}', 'PICKUP_DROPOFF', '{"zone_id":"hamra"}', '{"zone_id":"verdun"}')`);
  const b = await as(null,'service_role',`select status from public.wa_book(${cid}, ${q5[0]?.id}, '{"package_notes":"x","recipient_name":"a","recipient_phone":"70111222"}')`);
  return [a, b];
})());
log('driver account cannot book on WhatsApp', await (async () => {
  const dc = (await db.query(`insert into public.contacts (phone, profile_id) values ('96100000009','${D}') returning id`)).rows[0].id;
  const q = await as(null,'service_role',`select id from public.wa_quote(${dc}, '${D}', 'PICKUP_DROPOFF', '{"zone_id":"hamra"}', '{"zone_id":"verdun"}')`);
  return as(null,'service_role',`select id from public.wa_book(${dc}, ${q[0]?.id}, '{"package_notes":"x","recipient_name":"a","recipient_phone":"70111222"}')`);
})());

// ---- one search box: orders, areas, shops ----
log('search "hamra"', await as(C,'authenticated',`select kind, title, subtitle from public.app_search('hamra')`));
log('search arabic "الحمرا"', await as(C,'authenticated',`select kind, title from public.app_search('الحمرا')`));
log('search arabic with hamza/diacritics "الأشرفيّة"', await as(C,'authenticated',`select kind, title from public.app_search('الأشرفيّة')`));
log('search a shop by name', await as(C,'authenticated',`select kind, title, subtitle from public.app_search('pizza')`));
log('search my order by ref', await (async () => {
  const ref = wb[0].id.slice(0,6).toUpperCase();
  return as(G,'authenticated',`select kind, title, extra->>'status' status from public.app_search('${ref}')`);
})());
log('search my order by what was sent', await as(G,'authenticated',`select kind, title, subtitle from public.app_search('envelope')`));
log('search my order by area', await as(G,'authenticated',`select kind, count(*)::int n from public.app_search('sassine') group by kind`));
log('another client cannot see my orders in search', await as(X,'authenticated',`select kind, title from public.app_search('envelope') where kind='order'`));
log('search too short', await as(C,'authenticated',`select count(*)::int n from public.app_search('h')`));
log('shop phone never searchable', (await db.query(`select position('phone' in pg_get_functiondef('public.app_search(text,int)'::regprocedure)) = 0 ok`)).rows);

// ===========================================================================
// addresses · booking for later · no double orders · cancel reasons · audit
// ===========================================================================
const N='66666666-6666-4666-8666-666666666666';   // a fresh customer
await db.exec(`insert into auth.users (id, phone) values ('${N}','96170000006')`);

// ---- saved addresses ----
const addr = await as(N,'authenticated',`insert into public.client_addresses (client_id, title, kind, address, lat, lng, building, floor, apartment, landmark, is_favourite)
  values ('${N}','Home','HOME','Hamra, Bliss St',33.8959,35.4823,'Salam','3','12','across from the pharmacy',true) returning id, title, kind, is_favourite`);
log('save an address', addr);
const addrId = addr[0].id;
log('address line a captain reads', (await db.query(`select public.address_line(a.*) line from public.client_addresses a where a.id='${addrId}'`)).rows);
log('another customer cannot read it (expect [])', await as(X,'authenticated',`select id from public.client_addresses where id='${addrId}'`));
log('another customer cannot write into my book (fail)', await as(X,'authenticated',`insert into public.client_addresses (client_id,title,address,lat,lng) values ('${N}','hack','x',33.9,35.5)`));
await as(N,'authenticated',`select public.use_client_address('${addrId}')`);
log('using an address counts it', await as(N,'authenticated',`select use_count, last_used_at is not null used from public.client_addresses where id='${addrId}'`));

// ---- no double orders ----
const reqId = '55555555-5555-4555-8555-555555555555';
const order = (who, cols='', vals='') => `insert into public.orders (client_id,service_type,pickup_address,pickup_lat,pickup_lng,dropoff_address,dropoff_lat,dropoff_lng,package_notes,recipient_name,recipient_phone,item_price_amount,payment_method${cols})
  values ('${who}','PICKUP_DROPOFF','Hamra',33.8959,35.4823,'Achrafieh',33.8880,35.5200,'docs','Rami','70123456',0,'CASH'${vals}) returning id, status, scheduled_for`;
log('first tap books', await as(N,'authenticated', order(N, ',client_request_id', `,'${reqId}'`)));
log('second tap (fail — one order, not two)', await as(N,'authenticated', order(N, ',client_request_id', `,'${reqId}'`)));
log('another customer may reuse the same id', await as(X,'authenticated', order(X, ',client_request_id', `,'${reqId}'`)));

// ---- booking for later ----
const dispatches = async () => (await db.query(`select count(*)::int n from net.calls where url like '%dispatch-order'`)).rows[0].n;
const before = await dispatches();
const sched = await as(N,'authenticated', order(N, ',scheduled_for', `, now() + interval '3 hours'`));
log('booked for later → SCHEDULED and already priced', await as(N,'authenticated',`select status, scheduled_for is not null later, delivery_fee_lbp from public.orders where id='${sched[0].id}'`));
log('no captain pinged yet', (await dispatches()) === before);
log('too soon (fail)', await as(N,'authenticated', order(N, ',scheduled_for', `, now() + interval '5 minutes'`)));
log('too far ahead (fail)', await as(N,'authenticated', order(N, ',scheduled_for', `, now() + interval '60 days'`)));
await db.query(`update public.orders set scheduled_for = now() + interval '2 minutes' where id='${sched[0].id}'`);
await as(null,'service_role',`select public.release_due_scheduled_orders()`);
log('released when its time comes', (await db.query(`select status, dispatch_round from public.orders where id='${sched[0].id}'`)).rows);
log('and only then dispatched', (await dispatches()) > before);

// ---- cancelling with a reason ----
log('cancel with a reason', await as(N,'authenticated',`select status, cancel_reason, cancel_note, cancelled_by = '${N}' by_me from public.cancel_order('${sched[0].id}','CHANGED_MIND','booked by mistake')`));
log('cancel again (fail)', await as(N,'authenticated',`select status from public.cancel_order('${sched[0].id}','CHANGED_MIND')`));
const keep = await as(N,'authenticated', order(N));
log('the old one-argument cancel still works', await as(N,'authenticated',`select status, cancel_reason from public.cancel_order('${keep[0].id}')`));
const mine = await as(N,'authenticated', order(N));
log('a stranger cannot cancel my order (fail)', await as(X,'authenticated',`select status from public.cancel_order('${mine[0].id}','CHANGED_MIND')`));

// ---- reorder ----
log('reorder reads my own order', await as(N,'authenticated',`select public.reorder_source('${mine[0].id}') ->> 'pickup_address' pickup`));
log("reorder of someone else's order (expect blocked)", await as(X,'authenticated',`select public.reorder_source('${mine[0].id}') is null blocked`));

// ---- admin audit ----
log('a client cannot set an audit reason (fail)', await as(N,'authenticated',`select public.set_audit_reason('nice try')`));
await as(A,'authenticated',`select delivery_fee_lbp from public.admin_override_fee('${mine[0].id}', 150000, 'customer called, the captain was late')`);
log('admin fee change recorded with its reason', await as(A,'authenticated',
  `select action, entity, reason, before->>'delivery_fee_lbp' was, after->>'delivery_fee_lbp' now from public.admin_audit where entity='orders' order by id desc limit 1`));
await as(A,'authenticated',`select is_blocked from public.admin_set_driver('${D}', null, true, null, 'three complaints this week')`);
log('blocking a captain recorded', await as(A,'authenticated',
  `select action, reason, before->>'is_blocked' was, after->>'is_blocked' now from public.admin_audit where entity='drivers' order by id desc limit 1`));
log('a customer cannot read the audit trail (expect [])', await as(N,'authenticated',`select id from public.admin_audit`));
log('a customer cannot write into it (fail)', await as(N,'authenticated',`insert into public.admin_audit (action, entity, entity_id) values ('FAKE','orders','x')`));
