# أمثلة عملية

استخدم المسارات المطلقة على الكمبيوتر الذي يشغّل Gateway. تحقّق من توفر DocWen باستخدام `docwen_info` وفعّل `docwen_convert` قبل كتابة الملفات.

عند استخدام الإعداد الافتراضي `language: "auto"`، تستخدم العمليات التي تدعم اختيار اللغة لغة الإخراج المحفوظة في DocWen. يبقى نص المستند بلغته الأصلية.

## تحويل ملف Word إلى Markdown مع الاحتفاظ بالصور

افحص الملف باستخدام `docwen_inspect`.

```json
{ "file": "C:\\Documents\\report.docx" }
```

شغّل `docwen_convert` وحدّد مجلدًا جديدًا للنتائج. سيبقى ملف Word الأصلي كما هو. استخدم `overwrite: true` فقط إذا أردت استبدال مجلد النتائج الموجود بكل محتوياته.

```json
{
  "inputs": [
    {
      "file": "C:\\Documents\\report.docx",
      "kind": "document",
      "role": "source",
      "logicalPath": "documents/report.docx"
    }
  ],
  "to": "md",
  "outputDir": "C:\\Documents\\report-result",
  "keepImages": true,
  "ocr": false
}
```

## تحويل ملف Markdown والصور المرتبطة به إلى Word

تأكّد من توفر `convert.markdown_source.to_docx` باستخدام `docwen_info`. إذا كان ملف Markdown يشير إلى `assets/chart.png`، فمرّر الملفين إلى `docwen_convert`.

```json
{
  "inputs": [
    {
      "file": "C:\\Notes\\report.md",
      "kind": "document",
      "role": "source",
      "logicalPath": "documents/report.md"
    },
    {
      "file": "C:\\Images\\chart.png",
      "kind": "resource",
      "role": "linked_resource",
      "logicalPath": "documents/assets/chart.png"
    }
  ],
  "to": "docx",
  "outputDir": "C:\\Documents\\word-result"
}
```

يشير `file` إلى الموقع الفعلي للملف، ويتيح `logicalPath` مطابقة الصورة مع الرابط النسبي في المستند. أدرج كل صورة على حدة. يضمّن هذا التحويل الصور التي تحدّدها دون الحاجة إلى `keepImages`. استخدم خيارات الصور أو OCR فقط إذا كانت العملية المختارة تدعمها.

إذا كان تطبيقك يوفّر مستندًا سبق تحليله وخطة ترقيم، فراجع [المرجع التقني بالإنجليزية](../technical-details.md#tool-write-behavior).

## العثور على الملفات والتحقّق من حفظها

تجد قائمة الملفات المحفوظة في `output.artifacts`. عند نقل ملف Markdown، انقل الصور معه مع الحفاظ على بنية المجلدات. إذا كانت عدة ملفات متساوية الأهمية، فقد تكون قيمة `output.preferred_artifact` هي `null`.

إذا ظهرت `warning` مع `published`، فقد حُفظت الملفات بالفعل. إذا ظهرت `unconfirmed`، فتحقّق من مسارات الاسترداد المعروضة قبل إعادة المحاولة أو حذف أي ملف. عند الإبلاغ عن مشكلة، شارك `diagnostic_summary` فقط، فقد تتضمن النتيجة الكاملة مسارات أو نصوصًا من المستند.

إذا أعاد `docwen_info` الرمز `docwen_machine_host_unsupported` داخل حاوية Linux، فتحقّق مما إذا كانت عملية Gateway تستطيع قراءة قوائم العمليات الفرعية في `/proc`. أعد التحويل على مضيف مدعوم يتيح قراءة هذه القوائم.
