# SAREE3 – App Store listing (copy & paste)

## 1. Screenshots (iPhone 6.9")

In **Header and Search Results ▾**, switch to **App Previews and Screenshots**. Under **iPhone 6.9" Display**, drag in all 6 files from your folder **store-assets**, in order:

`iphone-screenshot-1.png` … `iphone-screenshot-6.png` (1290 × 2796).

Do the same in the English version (the same images work for both).

---

## 2. Arabic texts (the "Arabic" version)

**Promotional Text**
```
توصيل بالموتو لكل لبنان: أكل، صيدلية، أغراض ومشاوير — عندك عالسريع. تابع طلبك مباشرة عالخريطة.
```

**Description**
```
سريع – SAREE3 تطبيق توصيل بالموتو بكل لبنان.

شو فيك تعمل مع سريع؟
• تطلب أكل من المطاعم والمطابخ البيتية، مع منيو جديد كل يوم
• تبعت غرض أو طرد من مكان لمكان
• تطلب أغراض من الصيدلية والسوبرماركت والمحلات
• تتابع الكابتن مباشرة عالخريطة لحتى يوصلك
• تحكي مع المساعد الصوتي وهو بيعملك الطلب
• تبعت هدية لحدا بلبنان حتى لو كنت برّا البلد

الدفع: كاش عند التسليم أو Whish.
التطبيق بالعربي، الإنكليزي والفرنسي.

للمساعدة: واتساب 76 358 880
```

**Keywords**
```
توصيل,ديليفري,موتو,اكل,مطاعم,صيدلية,لبنان,بيروت,طلبات,مشاوير,delivery,lebanon
```

**Subtitle** (in App Information): `توصيل بالموتو بكل لبنان`

---

## 3. English texts

To add English: click **Arabic ▾** (top right of Product Page Information) → **Add** → **English (U.S.)**.

**Promotional Text**
```
Moto delivery across Lebanon: food, pharmacy, errands and packages, fast. Track your captain live on the map.
```

**Description**
```
SAREE3 (سريع) is the motorbike delivery app for all of Lebanon.

What you can do with SAREE3:
• Order food from restaurants and home kitchens, with new dishes every day
• Send a package or anything from one place to another
• Get things from pharmacies, supermarkets and shops
• Track your captain live on the map until they reach you
• Talk to the voice assistant and it places the order for you
• Send a gift to someone in Lebanon, even from abroad

Pay cash on delivery or with Whish.
Available in Arabic, English and French.

Need help? WhatsApp +961 76 358 880
```

**Keywords**
```
delivery,courier,moto,food,restaurants,pharmacy,lebanon,beirut,errands,package,order,express
```

**Subtitle:** `Moto delivery across Lebanon`

**Both languages:**
- Support URL: `https://saree3-app.com/support.html`
- Marketing URL: `https://saree3-app.com`

**Version page (once only):**
- Version: **1.1.0** (must match the build)
- Copyright: `2026 Elissa Abu Al Assal`

---

## 4. App Review Information (bottom of the version page)

**Sign-in required:** ✅ on
- **User name / Password:** a test customer account you create in the app (not your real or admin account).

**Contact information**
- First name: Elissa
- Last name: Abu Al Assal
- Phone: `+96170606980`
- Email: `appsaree3@gmail.com`

**Notes**
```
SAREE3 is an on-demand motorbike delivery app for Lebanon: food from restaurants, sending packages, and pharmacy/shop errands. Please sign in with the demo account above.

- Delivery operates only inside Lebanon. From outside Lebanon you can still browse restaurants and menus, build a cart and see prices.
- Payment is cash on delivery or Whish (a Lebanese wallet app); no in-app purchase of digital goods.
- Location is used to set pickup/drop-off points. Only delivery captains (driver accounts) share location in the background while they are online.
- The microphone is used only when the user taps the voice assistant.
- Account deletion: Settings > Delete account.
- Languages: Arabic, English and French (Settings > Language).
```

**Attachment:** none needed.

---

## 5. App Privacy (left menu → App Privacy → Get Started)

**Do you or your third-party partners collect data from this app?** → **Yes**

Tick these data types:

| Category | Data type | Why it's collected |
|---|---|---|
| Contact Info | **Name** | App Functionality |
| Contact Info | **Email Address** | App Functionality |
| Contact Info | **Phone Number** | App Functionality |
| Location | **Precise Location** | App Functionality |
| User Content | **Photos or Videos** (payment receipts, delivery proof) | App Functionality |
| User Content | **Audio Data** (voice assistant) | App Functionality |
| User Content | **Other User Content** (addresses, order notes) | App Functionality |
| Purchases | **Purchase History** (orders) | App Functionality |
| Identifiers | **User ID** | App Functionality |

For **every** data type, answer:
- **Linked to the user's identity?** → **Yes**
- **Used for tracking?** → **No**

Don't tick: Health, Financial Info, Contacts, Browsing/Search History, Usage Data, Diagnostics, Sensitive Info, Device ID.

**Privacy Policy URL:** `https://saree3-app.com/privacy.html`

Finally, click **Publish** (top right of App Privacy).

---

## 6. Other pages (left menu)

**App Information**
- Subtitle: see above (Arabic and English)
- Category: Primary **Food & Drink**, Secondary **Lifestyle**
- Content Rights: "Yes, it contains third-party content" (restaurant menus and photos) → "I have the necessary rights"
- Age Rating → Edit: answer **None / No** to everything → result **4+**

**Pricing and Availability**
- Price: **Free**
- Availability: **All countries**, so Lebanese abroad can send gifts

**App Encryption / export compliance:** already answered in the build (no extra encryption), so nothing to do.

---

## 7. Last step (only with the push build)

1. Apple enables Push Notifications.
2. Make the normal build: `eas build --profile production --platform ios`
3. Upload it: `eas submit --platform ios --latest`
4. Version page → **Build → +** → pick the new build → **Save** → **Add for Review** → **Submit**.
