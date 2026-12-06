// WhatsApp message templates SAREE3 uses outside the 24-hour service window.
// Create each one in WhatsApp Manager → Message templates with the SAME name,
// category and text (Arabic "ar" and English "en"). {{1}}, {{2}}… are variables.
// Meta refuses a template whose text starts or ends with a variable, so none do.
// scripts/create-wa-templates.ps1 creates all of them in one go from this list.
// The publishing guide lists them too; keep both in sync.

export type TemplateName =
  | 'saree3_order_assigned'
  | 'saree3_order_on_the_way'
  | 'saree3_order_delivered'
  | 'saree3_order_delivered_thanks'
  | 'saree3_order_cancelled'
  | 'saree3_captain_message'
  | 'saree3_offer'
  | 'saree3_driver_application'
  | 'saree3_restaurant_order'
  | 'saree3_team_copy'
  | 'saree3_partner_invite'
  | 'saree3_captain_order';

export const TEMPLATES: Record<TemplateName, { category: 'UTILITY' | 'MARKETING'; ar: string; en: string; vars: string[] }> = {
  saree3_order_assigned: {
    category: 'UTILITY',
    vars: ['recipient name', 'sender (shop or person)', 'captain first name', 'tracking link'],
    ar: 'مرحبا {{1}} 👋\nعندك توصيلة من {{2}} مع سريع.\nالكابتن {{3}} استلم الطلب وهو بالطريق.\nتابع التوصيلة: {{4}}\nبدك تقول شي للكابتن؟ ردّ على هالرسالة ومنوصّلو كلامك.',
    en: 'Hi {{1}} 👋\nYou have a delivery from {{2}} with SAREE3.\nCaptain {{3}} accepted it and is on the way.\nTrack it: {{4}}\nNeed to tell the captain something? Reply to this message and we will pass it on.',
  },
  saree3_order_on_the_way: {
    category: 'UTILITY',
    vars: ['recipient name', 'captain first name', 'sender', 'amount due on delivery', 'tracking link'],
    ar: 'مرحبا {{1}}، الكابتن {{2}} استلم غرضك من {{3}} وجايي لعندك 🏍️\nالمبلغ عند التسليم: {{4}}\nتابع التوصيلة: {{5}}\nشكراً لأنك اخترت سريع.',
    en: 'Hi {{1}}, captain {{2}} picked up your item from {{3}} and is heading to you 🏍️\nDue on delivery: {{4}}\nTrack it: {{5}}\nThanks for choosing SAREE3.',
  },
  saree3_order_delivered: {
    category: 'UTILITY',
    vars: ['sender'],
    ar: 'تم تسليم توصيلتك من {{1}} ✅ شكراً لأنك اخترت سريع.\nبدك يوصلك عروض وخصومات سريع على واتساب؟ ردّ بـ «نعم».',
    en: 'Your delivery from {{1}} was handed over ✅ Thanks for choosing SAREE3.\nWant SAREE3 offers and discounts on WhatsApp? Reply "YES".',
  },
  saree3_order_delivered_thanks: {
    category: 'UTILITY',
    vars: ['sender'],
    ar: 'تم تسليم توصيلتك من {{1}} ✅ شكراً لأنك اخترت سريع.',
    en: 'Your delivery from {{1}} was handed over ✅ Thanks for choosing SAREE3.',
  },
  saree3_order_cancelled: {
    category: 'UTILITY',
    vars: ['recipient name', 'sender'],
    ar: 'مرحبا {{1}}، انلغت التوصيلة من {{2}}. لأي سؤال ردّ على هالرسالة.',
    en: 'Hi {{1}}, the delivery from {{2}} was cancelled. Reply to this message if you have any questions.',
  },
  saree3_captain_message: {
    category: 'UTILITY',
    vars: ['sender', 'captain message'],
    ar: 'رسالة من كابتن سريع بخصوص توصيلتك من {{1}}:\n«{{2}}»\nردّ على هالرسالة ومنوصّل جوابك للكابتن.',
    en: 'Message from your SAREE3 captain about your delivery from {{1}}:\n"{{2}}"\nReply to this message and we will pass your answer to the captain.',
  },
  saree3_offer: {
    category: 'MARKETING',
    vars: ['first name', 'offer text', 'app link'],
    ar: 'مرحبا {{1}} 🎁\n{{2}}\nاطلب من تطبيق سريع: {{3}}\nلوقف العروض ردّ بـ «وقف».',
    en: 'Hi {{1}} 🎁\n{{2}}\nOrder in the SAREE3 app: {{3}}\nTo stop offers, reply "STOP".',
  },
  saree3_driver_application: {
    // To the team (81), when someone sends the online driver application form.
    category: 'UTILITY',
    vars: ['applicant name', 'applicant phone', 'licence', 'motorcycle', 'availability', 'link to the full application'],
    ar: 'طلب سائق جديد على استمارة سريع 🏍️\nالاسم: {{1}}\nالهاتف: {{2}}\nالرخصة: {{3}}\nالدراجة: {{4}}\nالدوام: {{5}}\nالطلب كامل مع الصور: {{6}}\nوصلت نسخة كمان على البريد appsaree3@gmail.com.',
    en: 'New driver application on the SAREE3 form 🏍️\nName: {{1}}\nPhone: {{2}}\nLicence: {{3}}\nMotorcycle: {{4}}\nAvailability: {{5}}\nFull application with photos: {{6}}\nA copy was also emailed to appsaree3@gmail.com.',
  },
  saree3_restaurant_order: {
    // To a restaurant (from 76), when a captain accepts a customer's order from its menu.
    category: 'UTILITY',
    vars: ['order ref', 'items on one line', 'food total', 'captain first name'],
    ar: 'طلب جديد من سريع 🛵\nرقم الطلب: {{1}}\nالطلب: {{2}}\nالمجموع: {{3}}\nالكابتن {{4}} جايي ياخدو، بلّشوا تحضّروه هلق 🙏\nلأي سؤال احكوا سريع على 81865658',
    en: 'New SAREE3 order 🛵\nOrder: {{1}}\nItems: {{2}}\nTotal: {{3}}\nCaptain {{4}} is on the way to collect it, please start preparing it now 🙏\nQuestions? Call SAREE3 on 81865658',
  },
  saree3_team_copy: {
    // To the SAREE3 owner's own number (app_settings.team_copy_whatsapp): a copy of every chat
    // message on 76 and every new order, when her 24-hour window is closed.
    category: 'UTILITY',
    vars: ['what happened', 'details on one line'],
    ar: 'نسخة لفريق سريع 🔔\n{{1}}\n{{2}}\nالتفاصيل بلوحة التحكم بتطبيق سريع.',
    en: 'SAREE3 team copy 🔔\n{{1}}\n{{2}}\nDetails are in the SAREE3 admin dashboard.',
  },
  saree3_captain_order: {
    // To a captain who has drivers.whatsapp_orders = true, whenever a new order is offered to him.
    category: 'UTILITY',
    vars: ['pickup place', 'delivery address', 'captain payout', 'pickup map link', 'delivery map link'],
    ar: 'طلب جديد لك من سريع 🏍️\nمن: {{1}}\nإلى: {{2}}\nربحك: {{3}}\nموقع الاستلام: {{4}}\nموقع التسليم: {{5}}\nافتح تطبيق سريع لقبول الطلب.',
    en: 'New SAREE3 order for you 🏍️\nFrom: {{1}}\nTo: {{2}}\nYour payout: {{3}}\nPickup location: {{4}}\nDelivery location: {{5}}\nOpen the SAREE3 app to accept the order.',
  },
  saree3_partner_invite: {
    // From the AI number to a shop or restaurant found on Google Maps (Admin → Partners).
    // Every reply goes to the team (wa-webhook), «وقف» / STOP opts them out.
    category: 'MARKETING',
    vars: ['business name'],
    ar: 'مرحبا {{1}} 👋\nمعكن فريق سريع، تطبيق توصيل لبناني 🛵\nحابين نضيفكن على التطبيق: التسجيل مجاني، وأول شهر بلا أي عمولة.\nبتستلموا الطلبات على تطبيق خاص فيكن، وكباتنتنا بيوصّلوها للزباين.\nمهتمين؟ ردّوا بـ «نعم» ومنحكيكن بالتفاصيل.\nلوقف الرسائل ردّوا بـ «وقف».',
    en: 'Hi {{1}} 👋\nThis is the SAREE3 team, a Lebanese delivery app 🛵\nWe would love to list you on the app: joining is free, with no commission for the first month.\nYou get the orders in your own app and our captains deliver them to your customers.\nInterested? Reply "YES" and we will tell you more.\nTo stop these messages, reply "STOP".',
  },
};

export function renderTemplate(name: TemplateName, lang: 'ar' | 'en', params: string[]) {
  return TEMPLATES[name][lang].replace(/\{\{(\d+)\}\}/g, (_, n) => params[Number(n) - 1] ?? '');
}
