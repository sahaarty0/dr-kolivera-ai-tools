# Phase 2 Runbook — Backend Migration (for Claude chat on the user's device)

> **انت (Claude chat) منفّذ، مش مصمّم.** الكود جاهز ومختبر. شغلتك: تلصق، تضبط، تشغّل، وتبلّغ.
> **ممنوع:** تعديل منطق الكود، إعادة كتابة دوال، "تحسينات" من عندك، أو حذف أي بيانات.
> لو خطوة فشلت: **وقّف**، وانقل رسالة الخطأ كما هي في التقرير. محاولة إصلاح واحدة بس لو السبب واضح (لصق ناقص/Property غلط).
> **ممنوع** تكتب أي ID أو إيميل أو key في أي ملف على GitHub.

## مصادر الكود (اقرأها raw من GitHub — branch `claude/exciting-archimedes-lhecgx`)
Base: `https://raw.githubusercontent.com/sahaarty0/dr-kolivera-ai-tools/claude/exciting-archimedes-lhecgx/recruitment-portal/apps-script/`
| ملف | يتلصق في |
|---|---|
| `shared/Registry.gs` | **المشروعين** (Engine + Web App) كملف اسمه `Registry` |
| `engine/Engine.gs` | مشروع الـ **Engine** (المربوط بالشيت) — بدل `Code.gs` |
| `webapp/Api.gs` | مشروع الـ **Web App** (standalone) — بدل `Code.gs`. **`index.html` يفضل زي ما هو** |

**طريقة اللصق في محرر Apps Script:** افتح الملف → Ctrl+A → Delete → الصق → Ctrl+S. اتأكد إن آخر سطر في المحرر = آخر سطر في الملف الأصلي (اللصق الناقص أشهر سبب للفشل).

---
## Step 0 — Backup (إجباري قبل أي تعديل)
1. شيت **Winners Recruitment Operations Control Center** → File → Make a copy → اسم: `BACKUP before v2 - <تاريخ النهارده>`.
2. في **كل مشروع من الاتنين**: انسخ محتوى `Code.gs` الحالي في Google Doc جديد اسمه `Code backup - Engine v1.0.3` / `Code backup - WebApp v1`.
3. ✅ سجّل: لينكات الـ 3 نسخ (في التقرير للمستخدم بس، مش GitHub).

## Step 1 — Engine: Script Properties
مشروع الـ Engine (من الشيت: Extensions → Apps Script) → ⚙️ Project Settings → Script Properties → Add:
- `MASTER_SPREADSHEET_ID` = قيمة `masterSpreadsheetId` من الكود القديم
- `ROOT_FOLDER_ID` = قيمة `rootFolderId` من الكود القديم

## Step 2 — Engine: ملف Legacy.gs مؤقت
قبل ما تمسح الكود القديم: اعمل ملف جديد `Legacy.gs` فيه بالظبط:
```js
const LEGACY_COMPANIES = [ /* انسخ مصفوفة companies من WRC القديم كما هي حرفياً: {folder, company, sheet, direct} */ ];
const LEGACY_TITLE_RULES = [
  // من detectDirectFolderTitle_ القديمة — انسخ الـ regex حرفياً بدون /.../i، وكل \ تبقى \\ جوه الـ string
  {company: '<اسم شركة الويتر/الكابتن كما في الكود>', title: 'Waiter',  pattern: '\\bwaiter\\b|ويتر|نادل|جرسون'},
  {company: '<نفس الشركة>',                            title: 'Captain', pattern: '\\bcaptain\\b|كابتن|رئيس صالة'},
  {company: '<اسم شركة المحاسب/المبيعات كما في الكود>', title: 'مسئول عمليات تجارية', pattern: 'مسئول عمليات تجارية|مسؤول عمليات تجارية|business operations|trade operations'},
  {company: '<نفس الشركة>',                            title: 'مسؤل مبيعات', pattern: 'مسؤل مبيعات|مسئول مبيعات|مسؤول مبيعات|\\bsales\\b'},
  {company: '<نفس الشركة>',                            title: 'محاسب', pattern: '\\baccountant\\b|\\baccounting\\b|محاسب'}
];
```
اسم الشركة في القواعد = نفس قيمة `company` في `LEGACY_COMPANIES` بالحرف. لو الكود القديم فيه قواعد زيادة عن دول، انقلها بنفس الشكل.

## Step 3 — Engine: استبدال الكود
1. **قبل الاستبدال:** Triggers (أيقونة المنبه) → امسح trigger `scanRecruitmentFolders` القديم (عشان مايشتغلش على كود نص لصق).
2. اعمل ملف `Registry` والصق `shared/Registry.gs`.
3. `Code.gs` → الصق `engine/Engine.gs` (أو اعمل `Engine.gs` وامسح `Code.gs`). **مفيش غير 3 ملفات: Registry, Engine, Legacy.**
4. Save. لو ظهر Syntax error → وقّف وبلّغ.

## Step 4 — Engine: تشغيل الترحيل (بالترتيب، من قائمة الدوال فوق ثم Run)
| # | الدالة | النتيجة المتوقعة في Execution log |
|---|---|---|
| 4.1 | `setupRegistry` | `Registry tabs ready: 08_PROJECTS, 09_TITLE_RULES, 10_USERS` (أول مرة هيطلب Authorization → Allow) |
| 4.2 | `seedRegistryFromLegacy` | `SEED DONE \| projects added=<عدد الشركات> \| rules added=<عدد القواعد>` |
| 4.3 | — | افتح تاب `08_PROJECTS`: عدد الصفوف = عدد الشركات القديمة، كلهم Active ✔. تاب `09_TITLE_RULES` فيه القواعد. تاب `10_USERS` فيه إيميل صاحب الحساب ADMIN |
| 4.4 | امسح `Legacy.gs` | — |
| 4.5 | `installRecruitmentEngine` | `WINNERS ENGINE 2.0.0 INSTALLED \| active projects: N`، بعدها `SYNC COMPLETE ...`، `CV REPAIR ...`، `STATS REFRESHED ...` |
| 4.6 | `recruitmentEngineStatus` | `scheduled` فيها `scanRecruitmentFolders` + `refreshProjectStats` (مرة واحدة لكل واحدة) |
| 4.7 | `parityCheck` | `PARITY \| sampled=5 \| identical=X` — انقل كل سطور MATCH/MISMATCH كما هي |

**قراءة نتيجة 4.7:** MISMATCH في name/phone لصف الـ recruiter عدّله بإيده = طبيعي. MISMATCH في **title** لشركة direct = **مشكلة في نقل القواعد** → راجع Step 2 حرفاً بحرف وبلّغ.

## Step 5 — Web App: استبدال الكود
مشروع الـ Web App (script.google.com → المشروع اللي فيه `doGet` و`index.html`):
1. Script Properties → Add: `MASTER_SPREADSHEET_ID` (نفس قيمة Step 1)، `ROOT_FOLDER_ID` (نفس قيمة Step 1)، `LOGO_FILE_ID` = قيمة `logoId` من الكود القديم. **`API_KEY` موجود — سيبه.**
2. اعمل ملف `Registry` والصق `shared/Registry.gs`.
3. `Code.gs` → الصق `webapp/Api.gs`. **متلمسش `index.html`.**
4. Save.

## Step 6 — Web App: اختبارات من المحرر
| # | الدالة | المتوقع |
|---|---|---|
| 6.1 | `testApiReadOnly` | `listProjects ok=true count=N` / `write with key -> {"ok":false,"error":"forbidden"}` / `dashboard ok=true requests rows=M` |
| 6.2 | `testProjectLifecycle` | 5 سطور ADD/ARCHIVE/RESTORE/ARCHIVE/LIST من غير error. في Drive: فولدر `ZZ Test Project` جوه الفولدر الرئيسي وجواه شيت `Candidates \| ZZ Test Project` |
| 6.3 | `cleanupTestProject` | `CLEANED P-xxx` والصف اتشال من `08_PROJECTS` |

## Step 7 — Web App: Deploy (نفس اللينك)
Deploy → Manage deployments → ✏️ Edit على الـ deployment الحالي → Version: **New version** → Deploy.
**ممنوع** "New deployment" (هيغيّر اللينك).
بعدها افتح اللينك القديم بالـ `?key=` → الداشبورد يفتح والأرقام زي قبل. وافتحه **من غير** key أو بـ key غلط → لازم يقول "الوصول مرفوض." **بس** (من غير أي رقم/طول).

## Step 8 — تحقق تشغيلي بعد 15 دقيقة
1. تاب `07_CV_SYNC_LOG`: فيه صفوف `Last Updated` حديثة أو مفيش ملفات جديدة (الاتنين OK).
2. Apps Script (Engine) → Executions: آخر 3 تشغيلات `scanRecruitmentFolders` = Completed.
3. تاب `08_PROJECTS` الأعمدة J:P فيها أرقام (بعد أول refresh).

---
## التقرير المطلوب (الصقه للمستخدم عشان يبعته للمراجِع)
```
PHASE 2 REPORT
Step 0 backups: done/failed
4.1: <log line>
4.2: <log line>
4.3: projects=<n> active=<n> rules=<n> admin row=yes/no
4.5: <INSTALLED line> | <SYNC COMPLETE line>
4.6: <scheduled list>
4.7: <PARITY line> + every MATCH/MISMATCH line
6.1: <3 lines>
6.2: ok/error + <error text>
6.3: <CLEANED line>
7: dashboard same=yes/no | denied message clean=yes/no
8: last 3 scan executions=<status>
Anything unexpected: <exact text>
```
**متكتبش في التقرير:** IDs، الـ API key، إيميلات.
