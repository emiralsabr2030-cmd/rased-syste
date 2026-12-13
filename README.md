# منظومة راصد السيادية — الإصدار المتقدم V3
**مطور النظام:** الجراح الصبري

تمت إعادة هيكلة وتنسيق المشروع وفصل آلية العمل بين الأجزاء لضمان عمل كل جزء بشكل مستقل ومتكامل (100%):

1. **مركز القيادة والسيطرة (`index.html`):**
   - بوابة دخول محمية (`ameer` / `106831`) مع إصلاح كامل لأخطاء الصياغة السابقة وضمان استجابة الواجهة والخرائط فوراً.
   - خرائط متعددة الطبقات (`Leaflet`: داكنة، أقمار صناعية، طرق ومعالم)، شريط إعادة عرض المسار (`Route Replay`)، تنبيه صوتي للنطاقات، وتصدير `CSV` سليم (`UTF-8 BOM`).

2. **تطبيق الآلة الحاسبة المموهة (`mobile/`):**
   - `rasedConfig.js`: إعدادات النظام والربط السحابي والوحدات في ملف واحد مركزي.
   - `rasedDb.js`: قاعدة بيانات محلية `SQLite` لحفظ النقاط وتنفيذ المزامنة دون فقدان بيانات عند انقطاع الإنترنت.
   - `rasedTrackerService.js`: التقاط إحداثيات `GPS` عالية الدقة وبيانات البطارية والحالة ومزامنتها عبر `rased_sync_events`.
   - `rasedRouteService.js`: حساب المسار والمسافة عبر `Supabase PostGIS` مع الرجوع التلقائي إلى `SQLite` المحلي.
   - `rasedBackgroundService.js`: تتبع مستمر في الخلفية عبر `expo-location` و`expo-task-manager`.
   - `App.js`: واجهة **الآلة الحاسبة** الكاملة التي تفتح لوحة **راصد — وحدة الرصد الميداني** عند إدخال `106831` متبوعاً بـ `=` وتعود للحاسبة عند الضغط على **إخفاء والعودة للحاسبة**.

3. **قاعدة البيانات المكانية (`supabase/rased_supabase.sql`):**
   - جداول `targets` و`location_logs` و`geofence_zones` و`target_zone_states` و`geofence_alerts` مع دوال `RPC` و`PostGIS` وتفعيل `Realtime`.

4. **تصدير ملف APK (`mobile/eas.json` و`mobile/app.json` و`.github/workflows/build-apk.yml`):**
   - جاهز للتصدير بصيغة `.apk` (`"buildType": "apk"`) عبر `eas build --platform android --profile preview` أو عبر مسار GitHub Actions بعد إضافة `EXPO_TOKEN` في أسرار المستودع.

للتفاصيل الكاملة راجع `docs/ARCHITECTURE_AND_SETUP.md`.
