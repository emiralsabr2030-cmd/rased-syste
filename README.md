# نظام راصد (Rased)
**مطور النظام:** الجراح الصبري  
**المنظومة:** نظام الرصد المكاني، تتبع المسارات، إدارة النطاقات الجغرافية، والعمل بدون إنترنت (Supabase + PostGIS + SQLite)

## بيانات الربط المدمجة مسبقاً
- **Supabase Project URL:** https://ynlgjfkydubavhmokllq.supabase.co
- **Publishable API Key:** sb_publishable__QgihIo6T39FDXhKS0pKCg_q0UUWpPU

## خطوات التشغيل السريعة من الهاتف
1. **قاعدة البيانات (`supabase/rased_supabase.sql`):**
   - افتح مشروعك في Supabase ثم افتح **SQL Editor**.
   - الصق محتوى ملف `supabase/rased_supabase.sql` ونفّذه بالكامل (يتضمن إنشاء الجداول، PostGIS، دوال `RPC`، وصلاحيات الوصول).
2. **لوحة العمليات (`index.html` عبر GitHub Pages):**
   - ارفع ملفات المستودع إلى GitHub وفعّل **GitHub Pages** (`Settings -> Pages` -> الفرع الرئيسي `/` ).
   - افتح الرابط وسجّل الدخول باستخدام:
     - اسم المستخدم: `ameer`
     - كلمة المرور: `106831`
3. **تطبيق الوحدة الميدانية (`mobile/`):**
   - ثبّت الحزم وشغّل التطبيق عبر Expo (`npm install` ثم `npx expo start`).
