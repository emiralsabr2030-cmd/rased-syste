# نظام راصد (Rased)
**مطور النظام:** الجراح الصبري  
**المنظومة:** نظام الرصد المكاني، تتبع المسارات، إدارة النطاقات الجغرافية، والعمل بدون إنترنت (Supabase + PostGIS + SQLite)

## خطوات التشغيل عبر GitHub و Supabase
1. **قاعدة البيانات (`supabase/rased_supabase.sql`):**
   - افتح مشروعك في Supabase ثم افتح **SQL Editor**.
   - الصق محتوى ملف `supabase/rased_supabase.sql` ونفّذه بالكامل.
2. **لوحة العمليات (`index.html`):**
   - ارفع ملفات المستودع إلى GitHub وفعّل **GitHub Pages** من إعدادات المستودع (`Settings -> Pages`).
   - افتح رابط اللوحة وسجّل الدخول باستخدام:
     - اسم المستخدم: `ameer`
     - كلمة المرور: `106831`
   - أدخل **Supabase Project URL** و **Anon Key** واحفظهما.
3. **تطبيق الوحدة الميدانية (`mobile/`):**
   - حدّث بيانات اتصال Supabase داخل `mobile/rasedTrackerService.js`.
   - ثبّت الحزم وشغّل التطبيق عبر Expo.
