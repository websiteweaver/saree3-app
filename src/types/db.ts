// Hand-written row types mirroring supabase/migrations.
// Regenerate with `supabase gen types typescript` once the project is live.

export type Role = 'client' | 'driver' | 'company' | 'admin';
export type Language = 'ar' | 'en' | 'fr';
export type ServiceType = 'PICKUP_DROPOFF' | 'STORE_ORDER' | 'URGENT';
export type Currency = 'LBP' | 'USD';
export type PaymentMethod = 'CASH' | 'WHISH' | 'OMT';
export type PaymentStatus = 'UNPAID' | 'PENDING_VERIFICATION' | 'PAID' | 'REJECTED';
export type OrderStatus = 'SCHEDULED' | 'PENDING' | 'ASSIGNED' | 'PICKED_UP' | 'COMPLETED' | 'CANCELLED';
export type CancelReason = 'CHANGED_MIND' | 'TOO_LONG' | 'WRONG_ADDRESS' | 'FOUND_OTHER' | 'BY_MISTAKE' | 'OTHER';
export type Region = 'BEIRUT' | 'GREATER_BEIRUT' | 'OUTSIDE';

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  phone_number: string | null;
  role: Role;
  language: Language;
  whatsapp_offers: boolean;
  created_at: string;
}

export interface Driver {
  id: string;
  vehicle_type: 'motorcycle' | 'car' | 'van';
  plate_number: string | null;
  is_online: boolean;
  is_approved: boolean;
  is_blocked: boolean;
  block_reason: 'CREDIT_LIMIT' | 'LOW_RATING' | 'MANUAL' | null;
  current_lat: number | null;
  current_lng: number | null;
  heading: number | null;
  current_zone_id: string | null;
  last_seen_at: string | null;
  wallet_balance_lbp: number;
  credit_limit_lbp: number;
  rating_avg: number | null;
  rating_count: number;
  id_document_path: string | null;
  license_path: string | null;
  vehicle_registration_path: string | null;
}

export interface Merchant {
  id: string;
  business_name: string;
  contact_name: string;
  phone: string;
  email: string | null;
  address: string;
  lat: number | null;
  lng: number | null;
  zone_id: string | null;
  is_approved: boolean;
  delivery_fee_override_lbp: number | null;
  created_at: string;
}

export interface MerchantStatement {
  merchant_id: string;
  business_name: string;
  month_start: string;
  deliveries: number;
  cancelled: number;
  delivery_fees_lbp: number;
  cash_collected_lbp: number;
  balance_lbp: number;
}

export interface Order {
  id: string;
  client_id: string;
  merchant_id: string | null;
  billing_mode: 'CUSTOMER' | 'MERCHANT_ACCOUNT';
  logged_by_driver: boolean;
  driver_id: string | null;
  service_type: ServiceType;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_address: string;
  dropoff_lat: number;
  dropoff_lng: number;
  pickup_zone_id: string | null;
  dropoff_zone_id: string | null;
  package_notes: string | null;
  /** Photo of the entrance / voice note from the customer, in the address-hints bucket (migration 091). */
  dropoff_hint_photo?: string | null;
  dropoff_hint_voice?: string | null;
  store_name: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  distance_km: number | null;
  item_price_amount: number;
  item_currency: Currency;
  item_price_lbp: number;
  /** "Buy for me" with an unknown price: item_price_lbp starts as the customer's MAXIMUM budget until the captain enters the real price. */
  is_budget?: boolean;
  budget_lbp?: number | null;
  delivery_fee_lbp: number | null;
  discount_lbp: number;
  discount_reason: 'PROMO' | 'FIRST_ORDER_FREE' | 'SECOND_ORDER_FREE' | 'POINTS' | null;
  promo_code: string | null;
  /** First-order offer from the restaurant: already taken off item_price_lbp. */
  food_discount_lbp?: number;
  tip_lbp: number;
  total_lbp: number;
  commission_lbp: number | null;
  driver_payout_lbp: number | null;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payer_wallet_phone: string | null;
  payment_reference: string | null;
  payment_receipt_path: string | null;
  status: OrderStatus;
  dispatch_round: number;
  assigned_at: string | null;
  arrived_at: string | null;
  picked_up_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  pickup_proof_path: string | null;
  dropoff_proof_path: string | null;
  rating: number | null;
  rating_comment: string | null;
  tracking_token: string;
  recipient_notified_at: string | null;
  /** Booked for later: the order waits in SCHEDULED until shortly before this time. */
  scheduled_for: string | null;
  /** Made once per order screen, so a double tap can't book two captains. */
  client_request_id: string | null;
  cancel_reason: CancelReason | string | null;
  cancel_note: string | null;
  cancelled_by: string | null;
  repeat_of: string | null;
  /** Ordered from a listed restaurant's menu: the cart, so "order again" can rebuild it. */
  restaurant_id?: string | null;
  cart_items?: { id: string; qty: number; name: string; price_lbp: number }[] | null;
  /** What the captain does when something is sold out. */
  if_unavailable?: 'CALL' | 'REPLACE' | 'REMOVE' | null;
  /** Restaurant app: WAITING for the kitchen → ACCEPTED (with prep_minutes) → READY, or REJECTED. Null = no app. */
  restaurant_status?: 'WAITING' | 'ACCEPTED' | 'READY' | 'REJECTED' | null;
  prep_minutes?: number | null;
  restaurant_answered_at?: string | null;
  restaurant_ready_at?: string | null;
  use_points?: boolean;
  points_used?: number;
  points_earned?: number;
  created_at: string;
}

export interface Favorite {
  id: number;
  client_id: string;
  restaurant_id: string | null;
  menu_item_id: string | null;
  created_at: string;
}

export interface PointsEntry {
  id: number;
  client_id: string;
  order_id: string | null;
  points: number;
  reason: 'EARN' | 'REDEEM' | 'REFUND' | 'ADJUST';
  note: string | null;
  created_at: string;
}

export interface OrderSubstitution {
  id: number;
  order_id: string;
  driver_id: string;
  missing: string;
  missing_price_lbp: number;
  replacement: string | null;
  replacement_price_lbp: number;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  auto: boolean;
  created_at: string;
  answered_at: string | null;
}

export interface OrderOffer {
  id: number;
  order_id: string;
  driver_id: string;
  distance_km: number | null;
  same_zone: boolean;
  round: number;
  response: 'SENT' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED';
  created_at: string;
  expires_at: string;
}

export interface Quote {
  delivery_fee_lbp: number;
  discount_lbp: number;
  discount_reason: Order['discount_reason'];
  item_price_lbp: number;
  total_lbp: number;
  commission_lbp: number;
  driver_payout_lbp: number;
  distance_km: number;
  pickup_zone_id: string | null;
  dropoff_zone_id: string | null;
  pickup_region: Region;
  dropoff_region: Region;
  total_usd: number;
  promo_error: 'INVALID' | 'EXPIRED' | 'EXHAUSTED' | 'ALREADY_USED' | null;
}

export interface Zone {
  id: string;
  name_en: string;
  name_ar: string;
  region: Region;
  center_lat: number;
  center_lng: number;
  radius_km: number;
  flat_price_lbp: number | null;
  flat_price_usd: number | null;
  is_active: boolean;
}

export interface AppSettings {
  /** Points: earned per $1 of delivery paid; points_per_usd_off of them = $1 off delivery. */
  points_enabled?: boolean;
  points_per_usd?: number;
  points_per_usd_off?: number;
  /** Talking to the assistant + spoken replies (OpenAI). Off until it's paid for. */
  assistant_voice?: boolean;
  beirut_flat_lbp: number;
  // Fees are typed in dollars; the *_lbp versions are worked out from them (migration 024).
  beirut_flat_usd?: number | null;
  greater_beirut_flat_usd?: number | null;
  outside_base_usd?: number | null;
  per_km_near_usd?: number | null;
  per_km_far_usd?: number | null;
  urgent_surcharge_usd?: number | null;
  store_order_surcharge_usd?: number | null;
  round_to_usd?: number | null;
  greater_beirut_flat_lbp: number;
  outside_base_lbp: number;
  outside_free_km: number;
  per_km_near_lbp: number;
  near_km_band: number;
  per_km_far_lbp: number;
  road_factor: number;
  urgent_surcharge_lbp: number;
  store_order_surcharge_lbp: number;
  night_surcharge_pct: number;
  round_to_lbp: number;
  usd_rate_lbp: number;
  second_order_free: boolean;
  first_order_free?: boolean;
  announce_new_stores?: boolean;
  announce_offers?: boolean;
  driver_share_pct: number;
  /** Pay captains by the hour (hours on each delivery x driver_hourly_usd) instead of a share of the fee. */
  driver_pay_hourly?: boolean;
  driver_hourly_usd?: number | null;
  default_credit_limit_lbp: number;
  offer_timeout_seconds: number;
  auto_block_min_rating: number;
  auto_block_min_ratings: number;
  require_proof_of_delivery: boolean;
  whish_number: string;
  omt_number: string;
  support_whatsapp: string;
  main_phone: string;
  wa_agent_number: string;
  human_support_whatsapp: string;
  dispatch_whatsapp: string;
  wa_notify_recipients: boolean;
  wa_daily_marketing_limit: number;
  tracking_base_url: string;
  app_download_url: string;
  /** Booking for later. */
  scheduling_enabled: boolean;
  schedule_lead_minutes: number;
  schedule_min_minutes: number;
  schedule_max_days: number;
}

/** Real phone numbers of an order — sender, shop and admins only (never drivers). */
export interface OrderPrivate {
  order_id: string;
  recipient_phone: string | null;
  recipient_contact_id: number | null;
  payer_wallet_phone: string | null;
  recipient_shared_lat: number | null;
  recipient_shared_lng: number | null;
}

export type OrderMessageSender = 'driver' | 'recipient' | 'client' | 'system' | 'admin';
export type QuickKey = 'ARRIVED_DROPOFF' | 'CANT_FIND' | 'LATE' | 'NO_ANSWER' | 'LOCATION';

export interface OrderMessage {
  id: number;
  order_id: string;
  sender: OrderMessageSender;
  sender_id: string | null;
  body: string;
  quick_key: QuickKey | null;
  shared_lat: number | null;
  shared_lng: number | null;
  wa_status: 'sent' | 'failed' | 'opted_out' | 'no_recipient' | null;
  created_at: string;
}

export interface OrderPeople {
  client_name: string | null;
  driver_name: string | null;
  driver_rating: number | null;
  vehicle_type: string | null;
  plate_number: string | null;
  shop_name: string | null;
}

export interface Contact {
  id: number;
  phone: string;
  name: string | null;
  language: Language;
  source: 'recipient' | 'client' | 'merchant' | 'driver' | 'whatsapp';
  profile_id: string | null;
  marketing_opt_in: boolean;
  marketing_opt_in_at: string | null;
  marketing_opt_in_source: string | null;
  offer_asked_at: string | null;
  opted_out_at: string | null;
  last_inbound_at: string | null;
  needs_human: boolean;
  bot_paused_until: string | null;
  orders_received: number;
  created_at: string;
  updated_at: string;
}

export interface WaMessage {
  id: number;
  contact_id: number;
  direction: 'in' | 'out';
  author: 'contact' | 'agent' | 'system' | 'admin' | 'driver';
  kind: string;
  category: 'utility' | 'marketing' | 'service' | null;
  template: string | null;
  body: string | null;
  order_id: string | null;
  status: string | null;
  error: string | null;
  lat?: number | null;
  lng?: number | null;
  /** Agent triage: intent, entities, distance_km, fare_lbp, fare_usd, awaiting_location */
  meta?: {
    intent?: string;
    entities?: { service_type?: string; pickup?: string; dropoff?: string; item_type?: string; payment_method?: string; company_name?: string };
    distance_km?: number;
    fare_lbp?: number;
    awaiting_location?: boolean;
    error?: string;
    /** Received photo / voice note: WhatsApp media id (kept ~30 days) */
    media_id?: string;
    voice_error?: string;
    media_error?: string;
  } | null;
  created_at: string;
}

export interface WalletTransaction {
  id: number;
  driver_id: string;
  order_id: string | null;
  kind: 'ORDER_SETTLEMENT' | 'TIP' | 'SETTLEMENT_PAYMENT' | 'PAYOUT' | 'ADJUSTMENT';
  amount_lbp: number;
  cash_collected_lbp: number;
  electronic_lbp: number;
  note: string | null;
  created_at: string;
}

export interface DailyReportRow {
  day: string;
  completed_orders: number;
  pickup_dropoff: number;
  store_orders: number;
  urgent_orders: number;
  gross_fees_lbp: number;
  discounts_lbp: number;
  net_commission_lbp: number;
  driver_payouts_lbp: number;
  tips_lbp: number;
  cash_collected_lbp: number;
  whish_lbp: number;
  omt_lbp: number;
  avg_rating: number | null;
}

export interface PromoCode {
  code: string;
  description: string | null;
  discount_type: 'PERCENT' | 'FIXED';
  discount_value: number;
  max_uses: number | null;
  used_count: number;
  per_user_limit: number;
  valid_until: string | null;
  is_active: boolean;
}

/** An address the customer saved: the pin plus what a captain needs at the door. */
export interface ClientAddress {
  id: string;
  client_id: string;
  title: string;
  kind: 'HOME' | 'WORK' | 'OTHER';
  address: string;
  lat: number;
  lng: number;
  building: string | null;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
  instructions: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  is_favourite: boolean;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
}

export interface AdminAudit {
  id: number;
  actor_id: string | null;
  action: string;
  entity: string;
  entity_id: string;
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: string;
}

export type PlaceKind = 'restaurant' | 'bakery' | 'shop';

export interface Restaurant {
  id: string;
  slug: string;
  kind: PlaceKind;
  /** 'laundry': the captain takes the clothes from the customer to the shop, and back when ready. */
  flow?: 'delivery' | 'laundry' | null;
  name: string;
  name_ar: string;
  tagline: string | null;
  logo_path: string | null;
  menu_image_path: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  is_active: boolean;
  sort: number;
  /** % off the food on a customer's first order from this place (0 = none). */
  first_order_off_pct?: number;
  /** Switched off by the restaurant in its app: customers can't order. */
  is_open?: boolean;
  /** Opening hours, Beirut time ('10:00:00' → '03:00:00' = open past midnight). Null = no fixed hours. */
  opens_at?: string | null;
  closes_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MenuItem {
  id: string;
  restaurant_id: string;
  category: string;
  category_en: string | null;
  name: string;
  name_en: string | null;
  description: string | null;
  price_lbp: number;
  /** Old price shown crossed out (a standing discount), when set. */
  compare_lbp?: number | null;
  image_path: string | null;
  is_available: boolean;
  /** Daily dish: shown to customers only on the date in available_on (Beirut). */
  daily?: boolean;
  /** Pinned by the restaurant: its section shows first. */
  pinned?: boolean;
  available_on?: string | null;
  /** A daily dish from tomorrow's menu, sent ahead: shown on that date too. */
  next_available_on?: string | null;
  sort: number;
  created_at: string;
}
