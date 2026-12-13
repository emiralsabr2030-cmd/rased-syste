# دليل البنية المفصولة والتشغيل وتصدير APK — منظومة راصد V3

## أولاً: فصل آلية العمل بين الأجزاء
- **طبقة البيانات المكانية (`supabase/rased_supabase.sql`):** مسؤولة عن تخزين الأهداف والنقاط، حساب المسافات عبر `ST_Length` و`ST_MakeLine`، تقييم الدخول والخروج من النطاقات (`ZONE_ENTRY` / `ZONE_EXIT`)، ومنع تكرار الأحداث عبر `event_id`.
- **طبقة الموبايل الميدانية (`mobile/`):**
  - `rasedConfig.js`: مصدر الإعدادات الموحد (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SECRET_UNLOCK_CODE`, `TRACKING_CONFIG`).
  - `rasedDb.js`: التخزين المحلي الموثوق (`SQLite`) في وضع الأوفلاين.
  - `rasedTrackerService.js`: الالتقاط الفوري للـ `GPS` والبطارية والمزامنة السحابية.
  - `rasedRouteService.js`: استرجاع المسارات وحساب المسافات (`PostGIS` ثم `SQLite`).
  - `rasedBackgroundService.js`: مهمة التتبع في الخلفية (`TaskManager`).
  - `App.js`: واجهة الحاسبة الظاهرية والفتح السري (`106831` ثم `=`).
- **طبقة القيادة والسيطرة (`index.html`):** واجهة المشغّل (`ameer` / `106831`) لعرض الخرائط والطبقات، النطاقات الجغرافية، التنبيهات الصوتية، إعادة عرض المسار، وتصدير `CSV`.

## ثانياً: خطوات التشغيل والتحقق
1. نفّذ كامل محتوى `supabase/rased_supabase.sql` داخل **SQL Editor** في Supabase.
2. ارفع `index.html` (والمستودع المحدث) إلى GitHub وانشره على GitHub Pages أو Vercel.
3. ادخل إلى صفحة الويب وسجّل الدخول بـ `ameer` وكلمة المرور `106831`.

## ثالثاً: خطوات تصدير ملف APK
- **الطريقة 1 (عبر EAS CLI محلياً أو من الطرفية):**
  ```bash
  cd mobile
  npm install --legacy-peer-deps
  npx eas-cli login
  npx eas-cli build --platform android --profile preview
  ```
  بعد انتهاء البناء ستحصل على رابط تنزيل ملف `.apk` مباشرة.
- **الطريقة 2 (عبر GitHub Actions):**
  أضف سر `EXPO_TOKEN` في إعدادات المستودع (`Settings -> Secrets and variables -> Actions`)، ثم شغّل مسار **Build Rased Calculator APK** من تبويب **Actions**.
