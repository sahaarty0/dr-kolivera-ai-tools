# Phase 1 — Current-State Assessment: CV Folder-to-Sheets Engine (v1.0.3)

> مصدر التحليل: `Code.gs` الوحيد في Apps Script المربوط بالـ Control Center (اتلصق في المحادثة).
> الكود نفسه **مش مرفوع هنا** لأنه فيه Folder/Sheet IDs وأسماء عملاء والريبو public.
> أسماء العملاء هنا مستبدلة بـ Project A…G.

## 1. الـ Pipeline الحالي (كما هو)
```
Trigger كل 5 دقايق → scanRecruitmentFolders()
  └─ لكل شركة في WRC.companies (7 شركات — hardcoded):
       ├─ كل subfolder = Job Tab (recursive)
       ├─ ملفات الفولدر الرئيسي → tab "direct" أو "UNSORTED"
       └─ لكل ملف CV جديد (حد أقصى 8 ملفات/تشغيلة):
            1. OCR عن طريق Drive conversion (ar/en، وتاني لغة لو فشل)
            2. استخراج: Name (label → filename → heuristic) + Phone (مصري ثم دولي)
            3. Title: من اسم الفولدر، أو regex خاص بالشركة (direct mode)
            4. صف جديد في شيت الشركة: ID | Name | Number | Title | Status | Comment | URL | FileID | Extraction | ImportedAt
            5. Status = Pending أو Needs Review (ناقص بيانات / رقم مكرر)
            6. تسجيل في 07_CV_SYNC_LOG
repairNeedsReviewCandidates() → إعادة OCR لحد 12 صف Needs Review، يملأ الفاضي بس
06_SOURCE_LINKS → عدّادات بـ IMPORTRANGE (Candidates / Interview)
02_RECRUITMENT_TRACKING → Client Interview = SUMIF من 06
```

## 2. نتائج جوهرية (Critical Findings)
| # | النتيجة | الأثر |
|---|---|---|
| F1 | الـ Engine والـ Web App **مشروعين Apps Script منفصلين** (الـ Web App مشروع standalone فيه `Code.gs` + `index.html`). | الاتنين لازم يقروا من نفس الـ registry عشان المشروع الجديد يظهر في الاتنين. |
| F2 | **مفيش Scoring في الكود.** اللي موجود: استخراج اسم/موبايل/وظيفة + Status. | لازم نحدد: الـ scoring موجود في مشروع تاني (مثلاً CV Check) ولا هيتبني جديد؟ |
| F3 | الشركات **hardcoded** في `WRC.companies`. | إضافة مشروع = تعديل كود + إعادة تشغيل installer. ده اللي هيتحل في Phase 2. |
| F4 | تحديد الوظيفة في الـ direct mode **regex مكتوب لكل شركة بالاسم** (`detectDirectFolderTitle_`). | مشروع جديد مش هياخد المنطق ده تلقائياً → لازم جدول قواعد (Title ← keywords) في الشيت. |
| F5 | العدّادات بتعتمد على **IMPORTRANGE**. | كل شيت مشروع جديد ممكن يحتاج "Allow access" يدوي → يكسر الأتمتة. *يحتاج تحقق عملي.* البديل: السكريبت يكتب الأرقام مباشرة. |

## 3. Bugs / مخاطر تشغيلية
| # | المشكلة | السيناريو | الأولوية |
|---|---|---|---|
| B1 | ملفات بحالة `ERROR` بتتعاد **كل تشغيلة** وبتاكل من حصة الـ 8 ملفات. | لو 8 ملفات بايظة في أول الشركات، **الـ engine يقف عملياً** والشركات اللي بعدها مش بتتسحب أبداً. | عالية |
| B2 | الشركات بتتلف بنفس الترتيب كل مرة (مفيش round-robin). | شركة فيها مئات CVs جديدة تأخر باقي الشركات ساعات. | متوسطة |
| B3 | كل تشغيلة (كل 5 دقايق) بتفتح **كل شيتات الشركات وكل التابات** (`readExistingFileIds_`) وتلف على **كل فولدرات Drive** حتى لو مفيش جديد. | مع زيادة المشاريع → بطء، استهلاك quota، وخطر حد الـ 6 دقايق. | عالية مع التوسع |
| B4 | `ensureCandidateTab_` بيعيد كتابة الـ header والـ validation وعرض الأعمدة **مع كل CV**. | بطء غير ضروري. | منخفضة |
| B5 | حالة `DUPLICATE_PHONE` في الـ log مش بتتولد أبداً (الرقم المكرر بيتسجل NEEDS_REVIEW). وفحص التكرار جوه نفس التاب بس. | مرشح يقدم على وظيفتين/شركتين مش بيتكشف. | منخفضة |
| B6 | رسالة الـ installer بتقول `companies: 6` والفعلي 7. | تجميلي. | منخفضة |
| B7 | نسخ الـ OCR المؤقتة بتروح **Trash** (مش حذف نهائي). | نسخ نصية من CVs (بيانات شخصية) بتفضل 30 يوم في سلة المهملات. | متوسطة (خصوصية) |

## 3b. الـ Web App الحالي (Dashboard)
**الموجود:** Sidebar فعلاً (5 صفحات: الحدوتة، الأرقام، الأولويات، الشركات، الروابط) + KPIs + قمع + رسوم d3 + جدول طلبات بفلاتر + ملخص أسبوعي. بيقرا بـ `google.script.run` من `04_PROCESS_CONTROL` و`06_SOURCE_LINKS`. **قراءة بس — مفيش أي كتابة.**

| # | المشكلة | الأثر | الأولوية |
|---|---|---|---|
| W1 | زراير الـ sidebar لونها فاتح (soft) ومش بارزة. | ده طلب صاحب المشروع المباشر. | عالية (UX) |
| W2 | `LINKS` (كل شيتات وفولدرات العملاء) و`TIMELINE` **مكتوبين يدوي في الـ HTML** بالـ IDs. | أي مشروع جديد = تعديل كود + redeploy. | عالية |
| W3 | النطاقات ثابتة: `A3:P60` و`B3:E60`. | لو الطلبات عدّت 57 صف، **الزيادة بتختفي من الداشبورد من غير أي تحذير**. | عالية مع التوسع |
| W4 | رسالة الرفض بتقول **طول المفتاح الصحيح** لأي حد. والمفتاح نفسه في الـ URL. | تسريب معلومة تسهّل التخمين؛ اللينك لو اتبعت/اتحفظ في history = وصول كامل. | متوسطة |
| W5 | `google.script.run` مش بيشتغل برّه Apps Script. | النقل لـ GitHub Pages محتاج API بـ JSON (`doGet`/`doPost` + `fetch`). | (متطلب Phase 2) |
| W6 | مفيش endpoints لإضافة/أرشفة مشروع. | لازم تتبني. | (متطلب Phase 2) |

## 4. اللي شغال كويس ويتحافظ عليه
- Lock يمنع تشغيلتين مع بعض.
- منع التكرار بالـ File ID (log + registry).
- عدم المساس بقرارات الـ recruiter (Approved/Rejected/Interviewed) ولا تعليقاته.
- OCR ثنائي اللغة + تطبيع الأرقام العربية.
- "Needs Review" بدل التخمين لما البيانات ناقصة.

## 5. اتجاه Phase 2 (مقترح للموافقة)
1. **`08_PROJECTS` registry** بدل `WRC.companies`: Project ID, Company, Folder ID, Sheet ID, Direct Tab, Active.
2. **`09_TITLE_RULES`**: Project ID | Title | Keywords — بديل عام لـ `detectDirectFolderTitle_` (والقواعد الحالية تتنقل له كما هي).
3. **IDs في Script Properties** مش في الكود → الكود يترفع على GitHub بأمان.
4. إصلاح B1 (حد أقصى محاولات + حالة `FAILED` نهائية)، B2 (round-robin بمؤشر محفوظ)، B3 (registry cache + فحص الملفات الجديدة بس).
5. الـ Web App: API بـ JSON بدل `google.script.run`، الروابط تتولد من `08_PROJECTS`، نطاقات ديناميكية (`getLastRow`)، وإلغاء كشف طول المفتاح.
6. استبدال IMPORTRANGE بعدّادات يكتبها السكريبت (بعد التحقق من F5).
7. **اختبار مطابقة:** نفس العينة من CVs قبل/بعد → نفس الاسم/الرقم/الوظيفة.

## 6. مطلوب قبل Phase 2
- [x] السكريبت اللي فيه `doGet` — اتستلم.
- [ ] مكان الـ Scoring الحالي (لو موجود) أو تعريف معاييره.
- [ ] تأكيد: أرشفة ولا حذف للمشاريع.
- [ ] مين اللي يدخل البوابة.
