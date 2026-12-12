# DocWen for OpenClaw

[English](https://github.com/ZHYX91/docwen-openclaw/blob/main/README.md) · [简体中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-CN.md) · [繁體中文](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.zh-TW.md) · [Deutsch](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.de-DE.md) · [Français](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.fr-FR.md) · [Español](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.es-ES.md) · [Português](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.pt-BR.md) · [Русский](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ru-RU.md) · [日本語](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ja-JP.md) · [한국어](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ko-KR.md) · [Tiếng Việt](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.vi-VN.md) · [العربية](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/user-guides/README.ar.md)

استخدم DocWen من داخل OpenClaw لفحص المستندات وتحويل الملفات ومعالجة ملفات PDF وجداول البيانات. تبقى الملفات على الكمبيوتر الذي يشغّل OpenClaw Gateway، ويعالجها محليًا برنامج DocWen المثبّت على ذلك الكمبيوتر.

قبل استخدام هذه الإضافة، ثبّت **DocWen 0.24.2 أو أحدث** بشكل مستقل. [تنزيل الإضافة](https://github.com/ZHYX91/docwen-openclaw/releases).

**متطلبات OpenClaw.** استخدم الإصدار `2026.10.5` من Gateway وواجهة الإضافات.

## ما الذي يمكنك فعله

- التعرّف إلى صيغة الملف ومعرفة التحويلات المتاحة.
- فحص Markdown بحثًا عن مشكلات دون تعديل الملف الأصلي.
- تحويل المستندات ودمج ملفات PDF أو تقسيمها ودمج جداول البيانات أو الصور.

## البدء السريع

1. **ثبّت DocWen بشكل مستقل.** على الكمبيوتر الذي يشغّل Gateway بنظام Windows x64 أو Ubuntu 24.04 x64، ثبّت [إصدارًا متوافقًا من DocWen](https://github.com/ZHYX91/docwen/releases) (0.24.2 أو أحدث). حدّد المسار المطلق الكامل للملف `DocWenCLI.exe` على Windows أو `DocWenCLI` على Linux. تثبيت الإضافة **لا يثبّت DocWen**.
2. **ثبّت إضافة OpenClaw.** نزّل ملف `openclaw-docwen-X.Y.Z.tgz` للإصدار المناسب من [صفحة إصدارات الإضافة](https://github.com/ZHYX91/docwen-openclaw/releases)، ثم ثبّته على الكمبيوتر الذي يشغّل Gateway:

   ```sh
   openclaw plugins install ./openclaw-docwen-X.Y.Z.tgz
   ```

   أثناء التثبيت التفاعلي، يطلب منك OpenClaw مراجعة إمكانات الإضافة.

3. **حدّد مكان DocWen في إعدادات الإضافة.** عيّن `plugins.entries.docwen.config.binaryPath` إلى المسار المطلق لملف DocWenCLI المثبّت على الكمبيوتر الذي يشغّل Gateway.

   يعمل الإصدار 4 افتراضيًا في وضع القراءة فقط حتى بعد الترقية أو عند استخدام ملف التعريف `full`. للسماح بالتحويل وحده، اضبط `plugins.entries.docwen.config.writeTools` على `["docwen_convert"]`. تظل قيود البوابة سارية.

   لاستخدام DocWen للقراءة فقط، أضف أسماء أدوات الكتابة الواردة في [نموذج الإعداد](../../openclaw-config.example.json5) إلى `tools.deny` واحتفظ بالإدخالات الموجودة. إذا لم تتوفر `docwen_info`، فراجع [إعدادات الوصول إلى الأدوات (بالإنجليزية)](../technical-details.md#tool-access).

   لتفعيل أداة كتابة واحدة مثل `docwen_convert`، أزِل إدخالها من قائمة المنع التي تنطبق على الوكيل. إذا كان ملف التعريف يستبعد الأداة، فوسّع نطاقه باستخدام `alsoAllow`. إذا كانت هناك أيضًا قائمة `allow` صريحة تنطبق على الوكيل، فأضف الأداة إليها كذلك. عند الحاجة إلى المفتاحين، استخدم نطاقًا مختلفًا لكلّ منهما.

4. **اختبر الاتصال دون تغيير الملفات.** اطلب من OpenClaw تشغيل `docwen_info` للتحقق من جاهزية DocWen. ثم استخدم `docwen_inspect` لفحص ملف، أو `docwen_resources` للبحث عن صيغة أو قالب، أو `docwen_validate_markdown` لفحص Markdown. وعندما تريد تحويل ملف، فعّل الأداة المناسبة واختر مجلد النتائج.

يتطلب التحويل مسارات مطلقة على كمبيوتر Gateway. اختر مجلد نتائج جديدًا لكل عملية. تبقى المجلدات الموجودة وملفات الإدخال كما هي. إذا تعذّر التأكد من نتيجة الكتابة، فلن تعيد الإضافة المحاولة تلقائيًا. راجع [أمثلة الاستخدام](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/examples/basic.ar.md) للمهام الشائعة و[مرجع الإعدادات (بالإنجليزية)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#configuration) للإعدادات.

على Linux، إذا أفادت الإضافة بأن نظام ملفات مجلد النتائج غير مدعوم، فاختر مجلدًا على نظام ملفات Linux الأصلي. قد يحدث هذا مع أقراص Windows المركّبة داخل WSL.

يعرض `docwen_info` من دون معاملات حالة DocWen وصيغ الإخراج التي تدعمها الإضافة وملخّصًا للإمكانات التي يعلنها DocWen Core يتضمن المعرّف ونوع العملية وحالة التوفّر. لمعرفة المدخلات والخيارات لإمكانية معيّنة، مرّر معرّفها الدقيق في `capabilityId`. لتنفيذ عملية في OpenClaw، اختر أداة مسجّلة يُسمح للوكيل الحالي باستخدامها والتزم بمعاملات إدخال تلك الأداة.

**صور Markdown:** قبل التحويل إلى Word، استدعِ `docwen_info` مع `{"capabilityId":"convert.markdown_source.to_docx"}` للتحقّق من توفّر الإمكانية وخياراتها. قدّم ملف Markdown كمستند `source`، وكل صورة مرتبطة به على حدة بدور `linked_resource`، مع `logicalPath` يطابق المسار المكتوب في Markdown. يجب أن تكون الملفات الفعلية على جهاز Gateway؛ لن تبحث الإضافة تلقائيًا في المجلدات المجاورة. لا تستخدم `keepImages` أو `ocr` أو `ocrLanguage` إلا إذا أعلنت القدرة المختارة دعم هذه الخيارات.

يعرض `docwen_validate_markdown` عدد الملاحظات حسب القاعدة. لإعادة فحص Markdown وحفظ تقرير JSON مفصّل، شغّل `DocWenCLI validate input.md --report report.json` في الطرفية على الكمبيوتر الذي يشغّل Gateway. يستخدم هذا الفحص إعدادات DocWen المحلية. تنطبق القواعد وخيارات التخطي التي اخترتها في OpenClaw على الاستدعاء السابق فقط. لاختيار تصحيح الرموز، أضف `--check symbol`. إذا لم تجد الطرفية `DocWenCLI`، فاستخدم المسار الكامل للملف التنفيذي المحدّد في `binaryPath`. في Windows PowerShell، ضع `&` قبل مسار الملف التنفيذي المحاط بعلامتي اقتباس.

## طريقة العمل

يستدعي OpenClaw ملف DocWen التنفيذي المحلي. يبقى الملف الأصلي كما هو عند فحصه. اختر مجلدًا لحفظ نتائج التحويل أو الدمج. تتحقق الإضافة من النتائج قبل حفظها، ولا تكرر تلقائيًا عملية كتابة تعذّر التأكد من نتيجتها.

يجب أن تشير المسارات إلى ملفات على **الكمبيوتر الذي يشغّل Gateway**، وليس إلى جهاز آخر متصل بـ OpenClaw. للاطلاع على قواعد الإدخال الدقيقة وسلوك الإلغاء وحالات الاستعادة، راجع [التفاصيل التقنية والأمنية (بالإنجليزية)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## الأدوات

| الأداة                        | وظيفتها                                           | الوصول إلى الملفات |
| ----------------------------- | ------------------------------------------------- | ------------------ |
| `docwen_info`                 | التحقق من تثبيت DocWen والميزات المتاحة           | قراءة فقط          |
| `docwen_inspect`              | تحديد صيغة الملف والإجراءات المتاحة               | قراءة فقط          |
| `docwen_resources`            | استعراض الصيغ والقوالب وأنظمة الترقيم             | قراءة فقط          |
| `docwen_validate_markdown`    | تحقّق من Markdown واعرض عدد الملاحظات حسب القاعدة | قراءة فقط          |
| `docwen_convert`              | تحويل الملفات إلى الصيغة المختارة                 | تحفظ النتائج       |
| `docwen_validate_docx`        | فحص ملف DOCX موجود وحفظ نسخة مع تعليقات           | تحفظ النتائج       |
| `docwen_number_markdown`      | إضافة أرقام عناوين Markdown أو إزالتها            | تحفظ النتائج       |
| `docwen_merge_pdfs`           | دمج ملفات PDF بالترتيب المحدد                     | تحفظ النتائج       |
| `docwen_split_pdf`            | حفظ الصفحات المحددة والمتبقية من PDF في ملفين     | تحفظ النتائج       |
| `docwen_merge_tables`         | دمج جداول البيانات                                | تحفظ النتائج       |
| `docwen_merge_images_to_tiff` | دمج الصور في ملف TIFF                             | تحفظ النتائج       |

لإضافة تعليقات التدقيق إلى ملف Word موجود، اسمح بالأداة `docwen_validate_docx` واختر مجلد `outputDir` منفصلًا. يبقى الأصل دون تغيير، ويشير `output.preferred_artifact` إلى النسخة ذات التعليقات. عند تحويل Markdown إلى DOCX، يقبل الكائن الاختياري `docwen_convert.proofread` القيم `enableSymbolPairing` و`enableSymbolCorrection` و`enableTyposRule` و`enableSensitiveWord`. تستخدم القواعد المحذوفة الإعدادات الافتراضية لنسخة DocWen المثبتة، ويُفحص مستند Word الناتج فقط. تحقّق من `validate.docx` في قائمة الإمكانات، واستخدم `capabilityId` مع `docwen_info` للاطّلاع على خيارات التحويل المحدّد. إذا لم تتوفر `validate.docx` أو خيار `proofread` للتحويل المختار، فحدّث DocWen قبل استخدامه. لا تنطبق هذه الخيارات على تصدير جداول البيانات.

تعتمد التحويلات المتاحة على برنامج DocWen المثبّت لديك. تتحقق الإضافة من الميزات التي يتيحها قبل بدء المهمة. لمعرفة حقول الإدخال وضوابط الكتابة، راجع [التفاصيل التقنية (بالإنجليزية)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## التطوير المحلي

```bash
npm ci
npm run check
npx openclaw plugins validate --root . --entry ./dist/index.js
```

استخدم بنية الإعدادات الموجودة في `openclaw-config.example.json5`. لمعرفة ما تغطيه الاختبارات وكيفية التحقق باستخدام حزمة DocWen جاهزة، راجع [الاختبارات والتحقق من الحزم (بالإنجليزية)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md#testing-and-package-acceptance).

## الإصدارات

ثبّت إصدارًا من الإضافة عبر [صفحة GitHub Releases](https://github.com/ZHYX91/docwen-openclaw/releases). لمعرفة خطوات بناء الإصدار واختباره والتحقق منه ونشره، راجع [دليل الإصدار للقائمين على المشروع (بالإنجليزية)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/releasing.md). تثبيت هذه الإضافة لا يثبّت DocWen ولا يحدّثه.

للتعرّف إلى تنظيم ملفات الشفرة المصدرية، راجع [التفاصيل التقنية (بالإنجليزية)](https://github.com/ZHYX91/docwen-openclaw/blob/main/docs/technical-details.md).

## الدعم والاقتراحات

استخدم [GitHub Issues](https://github.com/ZHYX91/docwen-openclaw/issues/new/choose) للأسئلة والإبلاغ عن الأخطاء وتقديم الاقتراحات. أبلغ عن المسائل الحساسة والثغرات المحتملة حصراً عبر [نموذج الإبلاغ الخاص](https://github.com/ZHYX91/docwen-openclaw/security/advisories/new). يقتصر تقديم طلبات السحب على مالك المستودع والمتعاونين المدعوين.
