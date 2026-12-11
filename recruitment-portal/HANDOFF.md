# Recruitment Portal — Handoff Brief (Cloud session → Claude Desktop)

> اقرأ الملف ده الأول قبل أي شغل. كل القرارات اللي هنا متوافق عليها مع صاحب المشروع.
> **الريبو public:** ممنوع تحط فيه أي `key`، Sheet ID، Deployment URL، إيميلات، أسماء مرشحين أو عملاء.

## 1. الهدف
تطوير بوابة متابعة الـ Recruitment (Apps Script web app حالي مربوط بشيت
"Winners Recruitment Operations Control Center") إلى:
1. واجهة فيها **Sidebar جانبي بزراير بارزة**.
2. الواجهة مستضافة على **GitHub Pages** (الريبو ده، مسار `/recruitment-portal/`).
3. **إضافة / إزالة مشاريع** من البوابة نفسها.
4. أي مشروع يتضاف **ياخد تلقائياً نفس الـ pipeline** المطبق على باقي الفولدرات: قراءة الـ CVs، الـ scoring، الـ sync، الداشبورد.

## 2. القرارات المعتمدة
| القرار | الاختيار |
|---|---|
| الاستضافة | Frontend على GitHub Pages + الداتا والمعالجة تفضل في Google (Apps Script كـ API) |
| معنى "مشروع" | **شركة/عميل** + فولدر Drive للـ CVs + شيت مرشحين |
| إزالة مشروع | **معتمد:** أرشفة (Active = FALSE) + استرجاع. مفيش حذف ملفات. |
| الدخول | **معتمد:** Google Sign-In + allowlist في الشيت. Admin (صاحب المشروع) يضيف/يأرشف، الـ recruiters مشاهدة. |
| الـ Scoring | **معتمد:** غير موجود حالياً في أي سكريبت؛ يتبني كمرحلة منفصلة بعد البوابة. |
| السكريبتات | Engine (bound للشيت) + Web App (standalone). تفاصيل في `docs/PHASE1_CURRENT_STATE.md`. |

## 3. هيكل الشيت الحالي (tabs)
`00_SETTINGS` (Companies, Recruiters, Request Status, Priority, Manpower Status, Health Flag) ·
`01_MANPOWER` · `02_RECRUITMENT_TRACKING` · `03_RECRUITER_ASSIGNMENT` · `04_PROCESS_CONTROL` ·
`05_DASHBOARD` · `06_SOURCE_LINKS` · `07_CV_SYNC_LOG`

## 4. الـ Architecture المطلوبة
### Backend (Apps Script — bound للشيت)
- Tab جديد `08_PROJECTS`: Project ID, Company, Drive Folder ID, Candidates Sheet ID, Active, Created At, Created By.
- API عبر `doGet`/`doPost` يرجّع JSON:
  - `listProjects`, `addProject`, `archiveProject`, `restoreProject`, `getDashboard`, `getRequests`, `runSync(projectId?)`.
- `addProject`: ينشئ فولدر CVs + شيت مرشحين من template + يسجل في `08_PROJECTS` و`06_SOURCE_LINKS` و`00_SETTINGS!Companies`.
- **الـ CV sync / scoring trigger يلف على `08_PROJECTS` (Active=TRUE)** بدل أي فولدرات hardcoded.
- حد 6 دقايق لكل execution → batching + checkpoint (PropertiesService) يكمّل من آخر نقطة.
- `doPost` يقبل `Content-Type: text/plain` (يتجنب CORS preflight).
- **ممنوع** إعادة كتابة منطق قراءة الـ CVs والـ scoring من الصفر — يتعمل refactor للكود الحالي بس.

### Frontend (GitHub Pages)
- Sidebar ثابت (RTL، عربي + مصطلحات إنجليزي): Dashboard · Projects · Requests · Recruiters · CV Sync · Settings + زرار بارز **"+ إضافة مشروع"**.
- Projects: كروت/جدول لكل شركة (عدد CVs، approved/rejected/pending، آخر sync، الحالة) + أرشفة بتأكيد.
- Responsive (موبايل: الـ sidebar يتحول drawer).
- الـ API URL يتقرا من config مش hardcoded في الريبو، أو يدخله المستخدم.

## 5. المطلوب من صاحب المشروع قبل التنفيذ
- [x] الكود اتستلم (Engine + Web App) — **مش مرفوع هنا** لأنه فيه IDs.
- [x] القرارات اتاخدت (الجدول فوق).
- [ ] قائمة إيميلات الـ recruiters (وقت التنفيذ، تتحط في الشيت مش في الريبو).

## 6. Acceptance Criteria
- [ ] إضافة مشروع من البوابة → فولدر + شيت + تسجيل، وأول sync يشتغل عليه بدون أي تعديل كود.
- [ ] أرشفة مشروع → يختفي من الـ pipeline والداشبورد، والملفات سليمة، وقابل للاسترجاع.
- [ ] نتائج الـ scoring للمشاريع القديمة **مطابقة** لقبل الـ refactor (قارن عينة).
- [ ] مفيش أي secret أو ID حساس في الريبو (`git grep` قبل كل push).
- [ ] الواجهة شغالة على desktop + موبايل.
- [ ] مستخدم مش في الـ allowlist ميقدرش يقرأ أو يعدل أي داتا.

## 7. بروتوكول المراجعة
- اشتغل على branch منفصل واعمل commits صغيرة واضحة، وادفعها على GitHub.
- كود الـ backend يتحفظ في `recruitment-portal/apps-script/` (بدون secrets) عشان يتراجع.
- بعد كل مرحلة: ابعت اسم الـ branch للـ session المراجِعة، وهي تراجع الـ diff ضد الـ Acceptance Criteria.

## 8. المراحل المقترحة
1. ✅ استلام الكود الحالي + توثيق الـ pipeline الحالي.
2. Backend: `08_PROJECTS` + API + تعميم الـ trigger.
3. Frontend: الـ sidebar + Projects + إضافة/أرشفة.
4. Auth + اختبار end-to-end + مقارنة نتائج الـ scoring.
