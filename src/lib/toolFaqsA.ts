import type { ToolQaItem } from '@/src/lib/toolContent';

export interface BilingualFaqs {
  ar: ToolQaItem[];
  en: ToolQaItem[];
}

export const TOOL_FAQS_A: Record<string, BilingualFaqs> = {
  'rotate-pdf': {
    ar: [
      {
        q: 'هل يمكنني تدوير صفحة واحدة فقط دون تغيير باقي صفحات الملف؟',
        a: 'نعم، اختر «صفحات محددة» وأدخل أرقام الصفحات مثل 2,5-7 أو اضغط زر التدوير أسفل معاينة كل صفحة على حدة.',
      },
      {
        q: 'ما زوايا التدوير المتاحة للصفحات المقلوبة أو المائلة؟',
        a: 'يمكنك تدوير الصفحات بزاوية 90° لليمين أو 90° لليسار أو 180° لقلب الصفحات المقلوبة رأساً على عقب.',
      },
      {
        q: 'هل يؤدي تدوير ملف PDF إلى فقدان دقة النصوص أو قابلية البحث؟',
        a: 'لا أبداً؛ التدوير يعدّل قيمة اتجاه الصفحة داخل بنية الملف فقط، فتبقى النصوص والخطوط والروابط بدقتها الأصلية.',
      },
      {
        q: 'هل يحفظ قارئ PDF في الجوال والكمبيوتر اتجاه التدوير الجديد دائماً؟',
        a: 'نعم، يتم حفظ التدوير بشكل دائم داخل بيانات كل صفحة بحيث يفتح الملف مستقيماً في جميع القارئات والطابعات.',
      },
    ],
    en: [
      {
        q: 'Can I rotate just one page without affecting the rest?',
        a: 'Yes. Pick specific page numbers (e.g., 2,5-7) or click the rotate button directly on any individual page thumbnail.',
      },
      {
        q: 'Which rotation angles are available?',
        a: 'You can rotate pages 90° clockwise, 90° counter-clockwise, or 180° to fix upside-down scans.',
      },
      {
        q: 'Does rotating pages blur text or remove searchability?',
        a: 'Never. Only the page orientation flag is updated, keeping all vector text, links, and fonts 100% lossless.',
      },
      {
        q: 'Will the new rotation persist across all PDF viewers?',
        a: 'Yes. The orientation is permanently written to each page dictionary so it opens correctly everywhere.',
      },
    ],
  },
  'extract-pages': {
    ar: [
      {
        q: 'كيف أستخرج صفحات متفرقة وغير متتالية في ملف واحد؟',
        a: 'اكتب أرقام الصفحات والنطاقات مفصولة بفاصلة مثل 1,3,7-10 ليتم تجميعها بالترتيب داخل ملف PDF جديد.',
      },
      {
        q: 'هل يمكنني حفظ كل صفحة مستخرجة كملف PDF مستقل بدلاً من ملف واحد؟',
        a: 'نعم، فعّل خيار حفظ الصفحات كملفات منفصلة للحصول على كل صفحة في ملف داخل حزمة ZIP مرتّبة.',
      },
      {
        q: 'هل يُعدّل الملف الأصلي أو تُحذف منه الصفحات عند الاستخراج؟',
        a: 'لا، الملف الأصلي يبقى سليماً على جهازك تماماً؛ الأداة تنشئ نسخة جديدة تحتوي على الصفحات المختارة فقط.',
      },
      {
        q: 'هل تبقى الروابط الداخلية والصور عالية الدقة بعد الاستخراج؟',
        a: 'نعم، تُنسخ الصفحات مباشرة من بنية الملف الأصلية دون إعادة تصوير أو ضغط للصور.',
      },
    ],
    en: [
      {
        q: 'How do I extract non-consecutive pages into a single PDF?',
        a: 'Enter comma-separated page numbers and ranges like 1,3,7-10 and they will be combined in order.',
      },
      {
        q: 'Can each extracted page be saved as its own PDF file?',
        a: 'Yes, choose separate files mode to bundle every extracted page individually inside a ZIP archive.',
      },
      {
        q: 'Does extracting pages alter my original PDF?',
        a: 'No. Your source file remains untouched; a brand-new PDF is generated with only your chosen pages.',
      },
      {
        q: 'Are original fonts and image sharpness preserved?',
        a: 'Yes. Pages are copied structurally without re-encoding or rasterizing content.',
      },
    ],
  },
  'delete-pages': {
    ar: [
      {
        q: 'هل يمكنني حذف الصفحات بالنقر مباشرةً على صورها المصغرة؟',
        a: 'نعم، تظهر معاينات الصفحات أمامك لتحديد أي صفحة بنقرة واحدة أو كتابة نطاقها لحذف عدة صفحات معاً.',
      },
      {
        q: 'ماذا لو حذفت صفحة بالخطأ قبل إنشاء الملف النهائي؟',
        a: 'بمجرد إعادة النقر على الصفحة أو تعديل النطاق يمكنك التراجع فوراً قبل الضغط على زر تطبيق الحذف.',
      },
      {
        q: 'هل يمكن حذف جميع صفحات الملف؟',
        a: 'لا، تشترط الأداة إبقاء صفحة واحدة على الأقل داخل الملف لضمان إنتاج ملف PDF صالح للفتح.',
      },
      {
        q: 'هل يقل حجم ملف PDF تلقائياً بعد حذف الصفحات غير المرغوب فيها؟',
        a: 'نعم غالباً؛ عند إزالة صفحات تحتوي على صور ثقيلة أو عناصر غير مستخدمة يُنشأ ملف جديد أخف حجماً.',
      },
    ],
    en: [
      {
        q: 'Can I mark pages for deletion by clicking thumbnails?',
        a: 'Yes. Toggle any page card directly in the grid or enter page ranges to remove multiple pages at once.',
      },
      {
        q: 'Can I undo removing a page before saving?',
        a: 'Yes, simply deselect the page thumbnail before clicking apply to restore it immediately.',
      },
      {
        q: 'What happens if I select every single page?',
        a: 'At least one page must remain so the resulting PDF stays valid and openable in readers.',
      },
      {
        q: 'Does deleting heavy pages shrink the file size?',
        a: 'Yes. Dropping image-heavy pages typically produces a noticeably smaller output PDF.',
      },
    ],
  },
  'reorder-pages': {
    ar: [
      {
        q: 'كيف أعيد ترتيب صفحات الملف بسهولة على شاشة الجوال؟',
        a: 'يمكنك استخدام أسهم التحريك (أمام/خلف) أو السحب والإفلات لوضع كل صفحة في موضعها الدقيق قبل الحفظ.',
      },
      {
        q: 'هل يمكنني تكرار صفحة معينة أو تغيير مكان الغلاف؟',
        a: 'نعم، اسحب الغلاف إلى البداية أو أدخل التسلسل المطلوب (مثل 3,1,2,4) لبناء الترتيب الذي يناسب مستندك.',
      },
      {
        q: 'هل يتغير ترقيم الصفحات المطبوع داخل النص بعد إعادة الترتيب؟',
        a: 'الأرقام المطبوعة داخل تصميم الصفحة تبقى كما هي؛ لإعادة الترقيم الفعلي استخدم أداة «ترقيم الصفحات» بعدها.',
      },
      {
        q: 'هل تتأثر جودة المخططات أو الخطوط العربية عند التبديل بين الصفحات؟',
        a: 'لا، تُنقل الصفحات بكامل مكوناتها الأصلية دون إعادة تحويل أو فقدان أي دقة.',
      },
    ],
    en: [
      {
        q: 'How can I reorder pages comfortably on mobile?',
        a: 'Use the crisp move-forward/back buttons on each thumbnail or drag-and-drop cards into the desired sequence.',
      },
      {
        q: 'Can I move the cover page or specify a custom order?',
        a: 'Yes. Drag the cover to slot 1 or type an explicit sequence such as 3,1,2,4.',
      },
      {
        q: 'Does reordering update printed page numbers inside the pages?',
        a: 'No, embedded printed numbers stay intact; chain the output to the Page Numbers tool to stamp fresh numbering.',
      },
      {
        q: 'Is page quality affected when rearranging?',
        a: 'No. Every page is copied verbatim in its original vector quality.',
      },
    ],
  },
  'page-numbers': {
    ar: [
      {
        q: 'هل يمكنني تخطي ترقيم صفحة الغلاف أو البدء من رقم محدد؟',
        a: 'نعم، حدّد «تخطي الصفحة الأولى» أو أدخل رقم البداية الذي تريده (مثل البدء من رقم 5 لجزء من كتاب).',
      },
      {
        q: 'ما صيغ الترقيم ومواضعه المتوفرة على الورقة؟',
        a: 'اختر بين «1»، «1 / 10»، «صفحة 1 من 10»، وضع الترقيم أعلى أو أسفل الصفحة في اليمين أو المنتصف أو اليسار.',
      },
      {
        q: 'هل يدعم الترقيم الأرقام العربية والخط العربي الواضح؟',
        a: 'نعم، يمكنك ضبط حجم الخط واللون والهامش بدقة وتضمين خطوط عربية سليمة داخل ملف PDF الناتج.',
      },
      {
        q: 'هل يختفي الترقيم إذا كانت الصفحة ذات خلفية داكنة؟',
        a: 'يمكنك تغيير لون رقم الصفحة إلى الأبيض أو درجة متباينة لضمان وضوحه التام على أي خلفية.',
      },
    ],
    en: [
      {
        q: 'Can I skip numbering the cover page or start at a custom number?',
        a: 'Yes. Enable skip-first-page and set any starting index (for example starting chapter 2 on page 15).',
      },
      {
        q: 'Which numbering formats and positions are offered?',
        a: 'Choose plain "1", "1 / 10", or "Page 1 of 10" placed in any top or bottom corner or centered.',
      },
      {
        q: 'Can I customize font size, margin, and color?',
        a: 'Yes, fine-tune color, size, and edge padding to match your document margins cleanly.',
      },
      {
        q: 'How do I keep numbers legible on dark backgrounds?',
        a: 'Pick a high-contrast white or bright ink color before stamping the pages.',
      },
    ],
  },
  watermark: {
    ar: [
      {
        q: 'هل يمكنني إضافة شعار الشركة كعلامة مائية بدلاً من النص؟',
        a: 'نعم، يمكنك التبديل بين العلامة النصية أو رفع صورة/شعار (يُفضّل PNG بخلفية شفافة) وضبط حجمها وموضعها.',
      },
      {
        q: 'كيف أجعل العلامة المائية مائلة وشبه شفافة دون حجب النص؟',
        a: 'عدّل شريط الشفافية (مثلاً 15% إلى 30%) وزاوية الدوران (45° أو -45°) لتظهر بوضوح أنيق خلف القراءة.',
      },
      {
        q: 'هل يدعم نص العلامة المائية الكلمات العربية المتصلة بشكل صحيح؟',
        a: 'نعم، يتم رسم النص العربي بخط متصل واتجاه سليم من اليمين إلى اليسار دون تقطع الأحرف.',
      },
      {
        q: 'هل يمكن تطبيق العلامة المائية على صفحات مختارة فقط؟',
        a: 'يمكنك اختيار تطبيقها على جميع الصفحات أو تحديد نطاق معين من الصفحات كصفحات الجداول أو المرفقات.',
      },
    ],
    en: [
      {
        q: 'Can I stamp a company logo instead of text?',
        a: 'Yes. Switch between text watermarks and image logos (transparent PNG works best) with adjustable scaling.',
      },
      {
        q: 'How do I keep the watermark subtle so text stays readable?',
        a: 'Lower the opacity slider to 15%–30% and tilt it diagonally (e.g., 45°) for a clean background mark.',
      },
      {
        q: 'Does Arabic watermark text shape properly?',
        a: 'Yes, Arabic characters are shaped and rendered cleanly right-to-left without broken letters.',
      },
      {
        q: 'Can I watermark only selected pages?',
        a: 'Yes, apply across all pages or limit the stamp to a custom page range.',
      },
    ],
  },
  'add-text': {
    ar: [
      {
        q: 'هل يعمل النص العربي المضاف داخل PDF بشكل متصل وسليم؟',
        a: 'نعم، تُدرج الأداة النصوص العربية متصلة وباتجاه RTL الصحيح مع دعم النصوص الإنجليزية والأرقام المختلطة.',
      },
      {
        q: 'هل يمكنني تحريك النص واختيار مكانه بدقة على الصفحة؟',
        a: 'نعم، انقر مباشرة على موقع الكتابة في المعاينة الحية واضبط حجم الخط واللون والمحاذاة بسهولة.',
      },
      {
        q: 'هل يمكنني إضافة أكثر من فقرة أو نص على صفحات مختلفة؟',
        a: 'بالتأكيد، يمكنك التنقل بين الصفحات وإضافة أي عدد من النصوص مع ضبط لون وحجم مستقل لكل عنصر.',
      },
      {
        q: 'هل يبقى النص المضاف ثابتاً عند الطباعة أو الفتح على جهاز آخر؟',
        a: 'نعم، يُدمج النص مباشرة داخل طبقة الصفحة ليظهر بالخط والموقع نفسه في كل الأجهزة والطابعات.',
      },
    ],
    en: [
      {
        q: 'Does added Arabic text render connected and right-to-left?',
        a: 'Yes. Arabic copy is shaped properly RTL alongside mixed English words and numbers.',
      },
      {
        q: 'Can I position text visually on the page?',
        a: 'Yes, click directly on the live page preview to place text and adjust font size and color.',
      },
      {
        q: 'Can I add multiple text blocks on different pages?',
        a: 'Yes, switch between pages freely and place as many styled labels or notes as you need.',
      },
      {
        q: 'Will my added text print accurately on other devices?',
        a: 'Yes, it is embedded right into the PDF page layer so positioning stays locked across viewers.',
      },
    ],
  },
  'add-image': {
    ar: [
      {
        q: 'ما صيغ الصور المدعومة لإدراجها داخل ملف PDF؟',
        a: 'تدعم الأداة صور PNG (بما فيها الخلفيات الشفافة كالأختام) وJPG وWebP بجودة واضحة.',
      },
      {
        q: 'هل يمكنني إضافة ختم شفاف أو شعار دون ظهور خلفية بيضاء؟',
        a: 'نعم، ارفع صورة PNG بخلفية شفافة وستُدمج بانسيابية فوق الصفحة دون مربع أبيض خلفها.',
      },
      {
        q: 'كيف أتحكم في حجم الصورة ومكانها على الصفحة المختارة؟',
        a: 'اختر رقم الصفحة ثم عدّل العرض والموقع مباشرة على معاينة الصفحة لتثبيتها في المكان الدقيق.',
      },
      {
        q: 'هل تتناسب جودة الصورة عند الطباعة الورقية؟',
        a: 'نعم، تُدرج الصورة بأبعادها الأصلية لتحافظ على حدة الشعارات والأختام والمخططات عند الطباعة.',
      },
    ],
    en: [
      {
        q: 'Which image formats can be inserted into a PDF?',
        a: 'You can insert PNG (including transparent stamps/logos), JPG, and WebP images.',
      },
      {
        q: 'Do transparent PNG stamps keep their transparency?',
        a: 'Yes. Alpha transparency is preserved cleanly without adding a white box behind the stamp.',
      },
      {
        q: 'How do I resize and place the image?',
        a: 'Select the target page and adjust size and coordinates directly against the visual page preview.',
      },
      {
        q: 'Will the inserted logo remain sharp when printed?',
        a: 'Yes, images are embedded at high fidelity so logos and seals print crisply.',
      },
    ],
  },
  'add-qr-pdf': {
    ar: [
      {
        q: 'ما أنواع المحتوى التي يمكن تحويلها إلى رمز QR داخل المستند؟',
        a: 'يمكنك إدراج رابط موقع أو ملف، نص حر، بريد إلكتروني، رقم هاتف، أو رابط تحقق لشهادة رسمية.',
      },
      {
        q: 'هل يبقى رمز QR قابلاً للمسح السريع بكاميرا الهاتف بعد الطباعة؟',
        a: 'نعم، يُرسم الرمز بدقة عالية وتباين واضح لضمان قراءته فوراً بالكاميرا سواء على الشاشة أو الورق.',
      },
      {
        q: 'هل يمكنني اختيار زاوية أو موضع محدد لوضع الرمز على الصفحة؟',
        a: 'نعم، يمكنك تحديد رقم الصفحة والموضع والحجم وإضافة نص تعريفي أسفل الرمز إن أردت.',
      },
      {
        q: 'هل تنتهي صلاحية رمز QR بعد فترة؟',
        a: 'لا إطلاقاً؛ الرمز ثابت ومشفّر مباشرة داخل ملف PDF ولا يعتمد على روابط تتبع أو خوادم وسيطة.',
      },
    ],
    en: [
      {
        q: 'What can I encode inside the PDF QR code?',
        a: 'Encode URLs, verification links, plain text, email addresses, or contact phone numbers.',
      },
      {
        q: 'Will the QR code scan reliably after printing?',
        a: 'Yes. It is generated at crisp high contrast so phone cameras read it instantly on screen or paper.',
      },
      {
        q: 'Can I choose the exact page and corner?',
        a: 'Yes, pick any page, adjust dimensions, and position the QR badge cleanly away from your text.',
      },
      {
        q: 'Do these QR codes ever expire?',
        a: 'Never. They are static direct QR codes with zero redirect servers or expiration timers.',
      },
    ],
  },
  'unlock-pdf': {
    ar: [
      {
        q: 'هل يمكنني فك حماية ملف PDF دون معرفة كلمة المرور؟',
        a: 'لأغراض قانونية وأمنية، تتطلب الملفات المشفّرة إدخال كلمة المرور الصحيحة لمرة واحدة لإزالة القفل منها نهائياً.',
      },
      {
        q: 'هل تدعم الأداة فك خزنة AES-256 التي أُنشئت بأداة حماية PDF؟',
        a: 'نعم، تتعرف الأداة تلقائياً على ملفات خزنة AES-256 وتستعيد الملف الأصلي كاملاً بدقته 100% بعد إدخال كلمة المرور.',
      },
      {
        q: 'هل تفك الأداة قيود النسخ والطباعة في ملفات PDF المقيدة؟',
        a: 'نعم، بمجرد فتح الملف يتم حفظ نسخة حرة بدون قيود تمنع الطباعة أو النسخ أو التعديل.',
      },
      {
        q: 'هل تُرسل كلمة المرور الخاصة بي لأي جهة؟',
        a: 'لا، عملية فك التشفير تجري محلياً بالكامل داخل متصفحك ولا تُحفظ أو تُرسل كلمة المرور أبداً.',
      },
    ],
    en: [
      {
        q: 'Can a password-locked PDF be unlocked without the password?',
        a: 'No. For privacy and security, encrypted PDFs require the valid password once to produce an unlocked copy.',
      },
      {
        q: 'Does it unlock AES-256 Vault PDFs created on Nova PDF?',
        a: 'Yes, it automatically detects AES-256 Vault files and restores the exact original PDF after verifying the password.',
      },
      {
        q: 'Does it remove printing and copy restrictions?',
        a: 'Yes, the unlocked output saves cleanly without viewer permission locks.',
      },
      {
        q: 'Is my password ever sent to a server?',
        a: 'Never. Decryption runs strictly in local browser memory.',
      },
    ],
  },
  'compare-pdf': {
    ar: [
      {
        q: 'كيف تعرض الأداة الفروقات بين نسختين من نفس ملف PDF؟',
        a: 'تقوم بمقارنة كل صفحة بصرياً ونصياً وإبراز التعديلات المضافة أو المحذوفة أو المتغيرة بالألوان بوضوح.',
      },
      {
        q: 'هل تكتشف التغييرات البسيطة في الأرقام أو التاريخ داخل العقود؟',
        a: 'نعم، المقارنة الدقيقة ترصد أي تغيير طفيف في حرف أو رقم أو توقيع أو حركة عنصر داخل الصفحة.',
      },
      {
        q: 'ماذا لو اختلف عدد الصفحات بين النسخة القديمة والجديدة؟',
        a: 'تعرض الأداة الصفحات المشتركة جنباً إلى جنب وتنبهك تلقائياً إلى الصفحات الزائدة أو المفقودة في إحدى النسختين.',
      },
      {
        q: 'هل يمكنني حفظ تقرير مرئي يوثّق الفروقات المكتشفة؟',
        a: 'نعم، يمكنك معاينة الصفحات المتأثرة وتنزيل ملخص مقارنة واضح لمشاركته أثناء المراجعة القانونية أو الهندسية.',
      },
    ],
    en: [
      {
        q: 'How are differences between two PDF versions shown?',
        a: 'Each page pair is compared visually and textually, highlighting changed, added, or removed regions clearly.',
      },
      {
        q: 'Can it catch tiny edits like changed dates or numbers?',
        a: 'Yes. Pixel-level and text diffs pinpoint subtle changes in figures, words, or signatures.',
      },
      {
        q: 'What if the two PDFs have different page counts?',
        a: 'Matched pages are compared side-by-side while extra or missing pages are clearly flagged.',
      },
      {
        q: 'Are confidential contract versions uploaded?',
        a: 'Never. Both PDFs are compared locally inside your browser.',
      },
    ],
  },
  'repair-pdf': {
    ar: [
      {
        q: 'ما أنواع أعطال ملفات PDF التي تستطيع الأداة إصلاحها؟',
        a: 'تعيد بناء جدول الفهرس (XRef) والبيانات الهيكلية التالفة، وتصلح الملفات التي تفشل في الفتح أو الطباعة بسبب انقطاع التحميل.',
      },
      {
        q: 'هل تستعيد الأداة الملفات التي حُذفت أو تعرّضت لتلف كامل في البايتات؟',
        a: 'إذا كانت بيانات الصفحات ما زالت موجودة تُستعاد بنجاح، أما إذا كان الملف فارغاً تماماً (0 بايت) فلا يمكن استرجاع محتوى غير موجود.',
      },
      {
        q: 'هل يتم إعادة ترميز الصور وخفض جودتها أثناء الإصلاح؟',
        a: 'في الوضع القياسي يُعاد حفظ البنية السليمة مباشرة؛ وإذا لزم الأمر يتوفر خيار إعادة البناء الآمن لإنقاذ الصفحات بصرياً.',
      },
      {
        q: 'كيف أتحقق أن الملف المُصلح يعمل فعلاً قبل تنزيله؟',
        a: 'يظهر الملف فوراً في شاشة المعاينة المدمجة للتأكد من فتح الصفحات بوضوح ثم تحميله يدوياً.',
      },
    ],
    en: [
      {
        q: 'Which PDF corruption issues can be repaired?',
        a: 'It rebuilds damaged XRef tables, object streams, and malformed headers that stop viewers from opening the file.',
      },
      {
        q: 'Can it fix a completely empty or zero-byte PDF?',
        a: 'No tool can recreate missing data; repair succeeds whenever intact page objects remain inside the file.',
      },
      {
        q: 'Does repairing degrade image quality?',
        a: 'Structural repair preserves original assets; visual rebuild mode is only used when raw streams are unreadable.',
      },
      {
        q: 'How can I confirm the repaired file opens cleanly?',
        a: 'Check every recovered page right inside the preview pane before downloading.',
      },
    ],
  },
  'two-up': {
    ar: [
      {
        q: 'متى يكون وضع صفحتين في ورقة واحدة أفضل من 4 صفحات؟',
        a: 'يُعد مثالياً للمذكرات والكتب ذات الخط الصغير أو الجداول التي تحتاج قراءة مريحة مع توفير 50% من الورق.',
      },
      {
        q: 'هل يُراعي ترتيب الصفحات اتجاه القراءة العربي (يمين ثم يسار)؟',
        a: 'نعم، يمكنك اختيار الترتيب العربي RTL لتظهر الصفحة الأولى يميناً والثانية يساراً أو الترتيب الإنجليزي LTR.',
      },
      {
        q: 'هل يمكنني إضافة خط فاصل أو إطار رفيع بين الصفحتين؟',
        a: 'نعم، يمكنك تفعيل الإطار والهوامش لتبدو الورقة مرتّبة وسهلة القراءة عند الطباعة أو القص.',
      },
      {
        q: 'ما اتجاه الورقة المستخدم في الناتج النهائي؟',
        a: 'يتم تجميع الصفحتين تلقائياً على ورق A4 أفقي (Landscape) لاستغلال كامل عرض الورقة دون تصغير مبالغ فيه.',
      },
    ],
    en: [
      {
        q: 'When should I choose 2-up instead of 4-up?',
        a: 'Use 2-up for small-font handouts or detailed tables to cut paper use in half while keeping text comfortable to read.',
      },
      {
        q: 'Does it support Arabic RTL page order?',
        a: 'Yes. Toggle RTL so page 1 sits on the right and page 2 on the left, or use LTR for English books.',
      },
      {
        q: 'Can I add borders and margins between pages?',
        a: 'Yes, optional separator frames and padding give each sheet a tidy print-ready appearance.',
      },
      {
        q: 'What paper orientation is exported?',
        a: 'Pages are placed side-by-side on A4 Landscape sheets to maximize readable scale.',
      },
    ],
  },
  'reverse-pdf': {
    ar: [
      {
        q: 'لماذا أحتاج إلى عكس ترتيب صفحات ملف PDF؟',
        a: 'يفيد جداً عند مسح الكتب أو الملازم ضوئياً من الخلف إلى الأمام أو تجهيز الملفات لطابعات تطبع الصفحات مقلوبة.',
      },
      {
        q: 'هل يعكس هذا الترتيب اتجاه الكتابة داخل كل صفحة؟',
        a: 'لا، تبقى كل صفحة سليمة كما هي؛ التغيير يقتصر على ترتيب ظهور الصفحات (الأخيرة تصبح الأولى وهكذا).',
      },
      {
        q: 'هل يمكنني عكس صفحات نطاق محدد فقط؟',
        a: 'تعكس الأداة كامل المستند بنقرة واحدة، ويمكنك استخدام «ترتيب الصفحات» إذا أردت عكس فصل واحد فقط.',
      },
      {
        q: 'هل تنخفض دقة الملف أو تتغير أحجام الصفحات بعد العكس؟',
        a: 'لا إطلاقاً؛ تُحفظ كل صفحة بنفس جودتها الأصلية ومقاسها دون أي إعادة ضغط.',
      },
    ],
    en: [
      {
        q: 'Why would I reverse PDF page order?',
        a: 'It is ideal for stacks scanned back-to-front or printers that output pages in reverse sequence.',
      },
      {
        q: 'Does reversing flip the text or layout on each page?',
        a: 'No. Only the order of pages changes (last page becomes first) while each page stays intact.',
      },
      {
        q: 'Can I reverse just one chapter instead of the whole PDF?',
        a: 'Use the Reorder Pages tool for partial swaps; Reverse PDF flips the entire document in one tap.',
      },
      {
        q: 'Are original page sizes and quality kept?',
        a: 'Yes, every page is copied losslessly without re-encoding.',
      },
    ],
  },
  'hide-info': {
    ar: [
      {
        q: 'هل الطمس الأسود أو الأبيض في هذه الأداة يُخفي النص نهائياً فعلاً؟',
        a: 'نعم، تقوم الأداة بإزالة بيانات النص تحت المنطقة المطموسة وتسطيح الصفحة بصرياً بحيث لا يمكن نسخها أو استرجاعها.',
      },
      {
        q: 'ما الفرق بين الطمس الآمن ووضع مستطيل عادي فوق النص؟',
        a: 'المستطيل العادي يترك النص مخفياً أسفله ويمكن تحديده ونسخه، أما الطمس الآمن هنا فيحرق المنطقة ويقضي على النص تماماً.',
      },
      {
        q: 'ما البيانات الشخصية التي يُنصح بطمسها قبل مشاركة الملف؟',
        a: 'أرقام الهوية الوطنية، الحسابات البنكية، العناوين، أرقام الهاتف، أو التواقيع في العقود والكشوف المالية.',
      },
      {
        q: 'هل تتيح الأداة إزالة البيانات الوصفية (Metadata) المخفية أيضاً؟',
        a: 'نعم، يوصى أيضاً بالتحقق من اسم المؤلف وسجل التعديلات قبل مشاركة المستندات الحساسة خارجياً.',
      },
    ],
    en: [
      {
        q: 'Does redaction permanently remove hidden text underneath?',
        a: 'Yes. Redacted areas are flattened into pixels so underlying text can never be selected, copied, or recovered.',
      },
      {
        q: 'How is true redaction different from drawing a black box?',
        a: 'Simple overlay shapes leave selectable text hidden underneath, whereas true redaction destroys that text layer permanently.',
      },
      {
        q: 'What sensitive details should I redact before sharing?',
        a: 'ID numbers, bank accounts, phone numbers, home addresses, and confidential amounts on contracts or statements.',
      },
      {
        q: 'Are my unredacted original files uploaded anywhere?',
        a: 'Never. All redaction happens strictly inside local browser memory.',
      },
    ],
  },
  'comments-pdf': {
    ar: [
      {
        q: 'ما أنواع التعليقات والملاحظات التي أستطيع إضافتها؟',
        a: 'يمكنك إضافة ملاحظات لاصقة، تمييز نصي بألوان مختلفة، أسهم ومربعات توضيحية، ورسوم حرة للمراجعة.',
      },
      {
        q: 'هل يمكنني مراجعة وتعديل ملفات الكتب أو الأبحاث باللغة العربية؟',
        a: 'نعم، تدعم الملاحظات النصية الكتابة العربية باتجاه RTL بوضوح كامل دون تداخل أو تقطع في الحروف.',
      },
      {
        q: 'هل تظهر التعليقات لدى الشخص الآخر عند فتح الملف على أي جهاز؟',
        a: 'نعم، يتم دمج التعليقات والتمييز داخل ملف PDF مباشرة بحيث تُعرض بشكل متطابق على الهاتف والكمبيوتر.',
      },
      {
        q: 'هل يمكنني تغيير لون التمييز أو سُمك القلم أثناء المراجعة؟',
        a: 'بالتأكيد، يمكنك التبديل بين عدة ألوان واضحة وضبط السُمك والشفافية لكل أداة مراجعة.',
      },
    ],
    en: [
      {
        q: 'What annotation tools are included?',
        a: 'Add sticky notes, colored text highlights, callout shapes, arrows, and freehand markup directly on pages.',
      },
      {
        q: 'Do Arabic notes display properly RTL?',
        a: 'Yes, Arabic comments shape cleanly right-to-left alongside English annotations.',
      },
      {
        q: 'Will recipients see my comments on any PDF viewer?',
        a: 'Yes. Annotations are embedded right inside the exported PDF so they appear consistently everywhere.',
      },
      {
        q: 'Can I switch highlight colors and pen thickness?',
        a: 'Yes, choose from multiple colors and adjust stroke width per annotation.',
      },
    ],
  },
  'grayscale-pdf': {
    ar: [
      {
        q: 'كم نسبة الحبر التي يوفرها تحويل PDF إلى أبيض وأسود؟',
        a: 'يزيل التحويل استهلاك الأحبار الملونة (السماوي والأرجواني والأصفر)، ووضع التباين الحاد يقلل أيضاً كمية الحبر الأسود للخلفيات.',
      },
      {
        q: 'ما الفرق بين درجات الرمادي (Grayscale) والأبيض والأسود الحاد؟',
        a: 'درجات الرمادي تحافظ على وضوح الصور والمخططات الفوتوغرافية، بينما الأبيض والأسود الحاد يعطي نصوصاً فائقة الحدة لتوفير أقصى قدر من الحبر.',
      },
      {
        q: 'هل يقلل التحويل إلى الرمادي حجم ملف PDF أيضاً؟',
        a: 'في كثير من الملفات الغنية بالصور الملونة يؤدي التوحيد اللوني مع ضبط الدقة إلى تصغير ملحوظ في حجم الملف.',
      },
      {
        q: 'هل يمكن تحويل عدة ملازم أو ملفات دفعة واحدة؟',
        a: 'نعم، يدعم رفع عدة ملفات ومعالجتها بالتتابع وتنزيلها في أرشيف ZIP واحد جاهز للطباعة.',
      },
    ],
    en: [
      {
        q: 'How much printer ink does grayscale conversion save?',
        a: 'It eliminates color toner completely, and crisp B&W mode cuts heavy background shading too.',
      },
      {
        q: 'What is the difference between Grayscale and Crisp B&W?',
        a: 'Grayscale keeps smooth tones for photos and charts, while Crisp B&W sharpens text for maximum ink savings.',
      },
      {
        q: 'Does converting to grayscale reduce file size?',
        a: 'Often yes—especially on image-heavy color slide decks and brochures.',
      },
      {
        q: 'Can I process multiple PDFs in one batch?',
        a: 'Yes. Upload several files together and download all grayscale PDFs in one ZIP archive.',
      },
    ],
  },
  'resize-pdf': {
    ar: [
      {
        q: 'ما مقاسات الورق القياسية المتوفرة لتوحيد ملف PDF؟',
        a: 'يدعم A4 وA3 وA5 وLetter وLegal مع إمكانية اختيار الوضع العمودي أو الأفقي أو مطابقة اتجاه كل صفحة.',
      },
      {
        q: 'ماذا يحدث إذا كان الملف يحتوي على مزيج من صفحات كبيرة وصغيرة؟',
        a: 'يتم تحجيم جميع الصفحات وتوسيطها تلقائياً داخل المقاس الموحّد المختار دون قصّ أي جزء من المحتوى.',
      },
      {
        q: 'هل تتشوه الأبعاد أو تتمدد الصور عند تغيير المقاس؟',
        a: 'لا، تحافظ الأداة على نسبة العرض إلى الارتفاع الأصلية لكل صفحة لضمان عدم تمدد النصوص أو الصور.',
      },
      {
        q: 'هل يمكن تغيير مقاس عدة ملفات معاً قبل دمجها للطباعة؟',
        a: 'نعم، يدعم المعالجة الجماعية لعدة ملفات معاً لتجهيزها فوراً للطباعة على مقاس A4 الموحد.',
      },
    ],
    en: [
      {
        q: 'Which standard paper sizes are supported?',
        a: 'Convert to A4, A3, A5, Letter, or Legal in Portrait, Landscape, or auto-matching orientation.',
      },
      {
        q: 'What happens to mixed-size pages inside one PDF?',
        a: 'Every page is scaled proportionally and centered inside the target canvas without cropping.',
      },
      {
        q: 'Will text or images stretch out of proportion?',
        a: 'No. Original aspect ratios are strictly locked so layouts remain crisp and accurate.',
      },
      {
        q: 'Can I resize several PDFs at once?',
        a: 'Yes, batch-resize multiple documents to uniform A4 sheets before printing or merging.',
      },
    ],
  },
  'crop-pdf': {
    ar: [
      {
        q: 'كيف يساعد قص الهوامش على تحسين القراءة في شاشات الجوال والأجهزة اللوحية؟',
        a: 'إزالة الفراغات البيضاء المحيطة تكبّر النص الفعلي تلقائياً على الشاشة فتقرأ بخط أوضح دون تكبير متكرر.',
      },
      {
        q: 'هل يمكنني تحديد قيمة قص مختلفة لكل جهة (أعلى، أسفل، يمين، يسار)؟',
        a: 'نعم، اضبط الهوامش الأربعة بدقة بالمليمتر أو بالنسبة المئوية لتناسب الكتب ذات الهوامش غير المتساوية.',
      },
      {
        q: 'هل يحذف القص جزءاً من بيانات الصفحة نهائياً أم يضبط إطار العرض؟',
        a: 'يضبط CropBox بدقة بحيث يُخفي الحواف الزائدة عند العرض والطباعة مع إمكانية المعاينة الحية قبل التطبيق.',
      },
      {
        q: 'هل يُطبّق القص على كل صفحات الملف دفعة واحدة؟',
        a: 'نعم، تتكرر أبعاد القص تلقائياً عبر جميع الصفحات مع الحفاظ على دقة النصوص والخطوط 100%.',
      },
    ],
    en: [
      {
        q: 'Why does cropping margins help on phones and tablets?',
        a: 'Trimming blank borders enlarges the actual text area so pages read comfortably without constant zooming.',
      },
      {
        q: 'Can I set independent margins for top, bottom, left, and right?',
        a: 'Yes, adjust each side separately to handle asymmetric book gutters and scanner borders.',
      },
      {
        q: 'Does cropping blur text or rasterize vector graphics?',
        a: 'Never. Adjusting the page CropBox keeps every character and vector line razor-sharp.',
      },
      {
        q: 'Can I preview the trimmed margins before saving?',
        a: 'Yes, verify the exact crop frame visually before applying across the document.',
      },
    ],
  },
  'four-up': {
    ar: [
      {
        q: 'كيف يرتّب هذا الوضع 4 صفحات في كل ورقة A4؟',
        a: 'يضع الصفحات في شبكة 2×2 متوازنة؛ ويمكنك اختيار اتجاه الترتيب العربي (يمين ثم يسار) أو الإنجليزي.',
      },
      {
        q: 'كم نسبة التوفير في الورق عند استخدام 4 صفحات في ورقة؟',
        a: 'يوفر 75% من عدد الأوراق فوراً (ملف من 40 صفحة يُطبع في 10 أوراق فقط، أو 5 أوراق عند الطباعة على الوجهين).',
      },
      {
        q: 'هل يناسب هذا الخيار شرائح العروض التقديمية (PowerPoint/PDF)؟',
        a: 'نعم، الشرائح ذات الخط الكبير مثالية تماماً لشبكة 2×2 وتُعد أفضل طريقة لطباعة ملخصات المحاضرات.',
      },
      {
        q: 'هل يمكن إضافة خطوط فاصلة رفيعة بين المربعات الأربعة؟',
        a: 'نعم، تفعيل الإطار الفاصل يساعدك على التمييز البصري السريع بين الصفحات أو قصّها بانتظام لاحقاً.',
      },
    ],
    en: [
      {
        q: 'How are pages arranged in 4-up mode?',
        a: 'Four pages fit neatly into a 2×2 grid per sheet, supporting both Arabic RTL and English LTR reading order.',
      },
      {
        q: 'How much paper does 4-up printing save?',
        a: 'It cuts paper usage by 75%—a 40-page handout prints onto just 10 single-sided sheets (or 5 duplex).',
      },
      {
        q: 'Is it great for lecture slides?',
        a: 'Yes. Large-font slide decks remain crisp and readable in a 2×2 study sheet layout.',
      },
      {
        q: 'Can I add border lines between the four cells?',
        a: 'Yes, optional clean dividers separate each cell visually for easy reading or trimming.',
      },
    ],
  },
  'edit-pdf': {
    ar: [
      {
        q: 'ما التعديلات التي يمكنني تنفيذها مباشرة داخل المحرر المرئي؟',
        a: 'يمكنك إضافة نصوص عربية وإنجليزية، التمييز بالألوان، الرسم الحر، الأشكال الهندسية، الطمس الأبيض، والأختام.',
      },
      {
        q: 'كيف أخفي كلمة أو رقماً قديماً وأكتب فوقه القيمة الجديدة؟',
        a: 'استخدم أداة «الطمس الأبيض» لتغطية النص القديم بدقة، ثم أضف مربع نص جديد بنفس الحجم واللون فوقه.',
      },
      {
        q: 'هل يدعم المحرر التراجع السريع (Undo) عن آخر خطوة؟',
        a: 'نعم، يمكنك التراجع أو مسح عناصر محددة في أي لحظة قبل حفظ وتصدير النسخة النهائية.',
      },
      {
        q: 'هل تظهر تعديلاتي واضحة في الجوال عند التصدير النهائي؟',
        a: 'نعم، يُدمج كل تعديل بدقة متطابقة مع شاشة المعاينة داخل ملف PDF صالح للفتح والطباعة في كل مكان.',
      },
    ],
    en: [
      {
        q: 'Which tools are inside the visual PDF editor?',
        a: 'Add RTL/LTR text, highlights, freehand ink, shapes, whiteout masking, and custom stamps directly on each page.',
      },
      {
        q: 'How do I replace a wrong word or date on a PDF?',
        a: 'Mask the old text with the whiteout box, then place a fresh text item right over it in matching size and color.',
      },
      {
        q: 'Can I undo my last edit before saving?',
        a: 'Yes, undo or remove individual elements freely before exporting the final PDF.',
      },
      {
        q: 'Are edits burned into the exported PDF?',
        a: 'Yes, all elements are cleanly embedded so every viewer renders the identical result.',
      },
    ],
  },
  'pdf-forms': {
    ar: [
      {
        q: 'هل يمكنني تعبئة حقول النماذج التفاعلية داخل المتصفح مباشرة؟',
        a: 'نعم، تتعرف الأداة على حقول النص والقوائم المنسدلة وخانات الاختيار (Checkboxes) لتعبئتها وحفظها فوراً.',
      },
      {
        q: 'ماذا أفعل إذا كان النموذج ممسوحاً ضوئياً بدون حقول قابلة للكتابة؟',
        a: 'يمكنك استخدام أداة «إضافة نص» أو «تعديل ملف PDF» للكتابة فوق الفراغات يدوياً مع إضافة توقيعك.',
      },
      {
        q: 'هل يفضل تسطيح النموذج بعد تعبئته قبل إرساله للجهات الرسمية؟',
        a: 'نعم، تسطيح الحقول يمنع تعديل البيانات المدخلة من قِبل الآخرين ويضمن ظهورها بوضوح في كل الطابعات.',
      },
      {
        q: 'هل تدعم الحقول كتابة الأسماء والعناوين العربية؟',
        a: 'نعم، يتم تضمين خط عربي داعم لإظهار البيانات العربية متصلة وسليمة داخل النموذج المحفوظ.',
      },
    ],
    en: [
      {
        q: 'Can I fill interactive PDF form fields directly in the browser?',
        a: 'Yes. Text inputs, checkboxes, and dropdown fields are detected for fast inline completion.',
      },
      {
        q: 'What if my form is a flat scanned PDF with no fields?',
        a: 'Use the Edit PDF or Add Text tool to type answers neatly onto the blank lines and sign.',
      },
      {
        q: 'Should I flatten the form after filling it out?',
        a: 'Flattening locks your answers in place so recipients cannot accidentally edit or lose your entries.',
      },
      {
        q: 'Are private form details uploaded anywhere?',
        a: 'Never. All form entries stay strictly inside your browser.',
      },
    ],
  },
  'header-footer': {
    ar: [
      {
        q: 'ما الفرق بين الرأس والتذييل وأداة ترقيم الصفحات؟',
        a: 'الرأس والتذييل يتيحان إضافة نصوص مخصصة مثل اسم الشركة، عنوان المستند، التاريخ، والرقم التلقائي في وقت واحد.',
      },
      {
        q: 'هل يمكنني تضمين رقم الصفحة التلقائي داخل التذييل؟',
        a: 'نعم، يمكنك استخدام المتغيرات مثل رقم الصفحة وإجمالي الصفحات ليتغير الرقم تلقائياً على كل ورقة.',
      },
      {
        q: 'هل أستطيع استثناء صفحة الغلاف من الرأس والتذييل؟',
        a: 'نعم، فعّل خيار تخطي الصفحة الأولى للحفاظ على تصميم غلاف البحث أو التقرير نظيفاً تماماً.',
      },
      {
        q: 'هل يُدعم الخط العربي الكامل داخل الرأس والتذييل؟',
        a: 'نعم، تُعرض النصوص العربية متصلة وباتجاه RTL الصحيح مع إمكانية ضبط اللون وحجم الخط والهامش.',
      },
    ],
    en: [
      {
        q: 'How is Header & Footer different from Page Numbers?',
        a: 'It lets you combine company names, document titles, dates, and dynamic page counters across top and bottom zones.',
      },
      {
        q: 'Can I mix custom text with automatic page numbers?',
        a: 'Yes, include dynamic page tokens alongside your custom title or confidentiality label.',
      },
      {
        q: 'Can I skip the cover page?',
        a: 'Yes, leave page 1 clean so your cover design remains uncluttered.',
      },
      {
        q: 'Does it support right-to-left Arabic titles?',
        a: 'Yes, Arabic headers and footers render connected RTL with customizable color and size.',
      },
    ],
  },
  'booklet-pdf': {
    ar: [
      {
        q: 'كيف يعمل تنسيق الكتيب (Booklet) عند الطباعة؟',
        a: 'يُعيد ترتيب الصفحات تلقائياً على أوراق A4 أفقية مزدوجة بحيث عند طباعتها على الوجهين وطيّها من المنتصف تصبح كتيباً متسلسلاً.',
      },
      {
        q: 'ماذا لو لم يكن عدد صفحات ملفي من مضاعفات الرقم 4؟',
        a: 'تضيف الأداة تلقائياً صفحات بيضاء في النهاية لإكمال مضاعفات 4 بحيث لا تنزاح أي صفحة عند الطيّ.',
      },
      {
        q: 'هل يدعم الكتيب التجليد العربي من اليمين إلى اليسار؟',
        a: 'نعم، اختر اتجاه الكتيب العربي RTL ليُفتح من اليمين إلى اليسار كالكتب والكتيبات العربية الأصيلة.',
      },
      {
        q: 'ما إعداد الطباعة الصحيح في الطابعة بعد تنزيل الملف؟',
        a: 'اختر الطباعة على الوجهين مع «القلب على الحافة القصيرة» (Flip on short edge) لكي لا تظهر الصفحات مقلوبة.',
      },
    ],
    en: [
      {
        q: 'How does booklet imposition work?',
        a: 'Pages are paired and re-ordered on landscape sheets so that duplex-printing and folding in half yields a sequential booklet.',
      },
      {
        q: 'What if my page count is not a multiple of 4?',
        a: 'Blank filler pages are appended automatically so every folded spread lines up properly.',
      },
      {
        q: 'Does it support right-to-left Arabic binding?',
        a: 'Yes. Select RTL binding so your folded booklet opens naturally right-to-left.',
      },
      {
        q: 'Which printer setting should I pick?',
        a: 'Print double-sided with "Flip on short edge" enabled so reverse sides align upright.',
      },
    ],
  },
  'flatten-pdf': {
    ar: [
      {
        q: 'ماذا يعني «تسطيح» ملف PDF ومتى أحتاج إليه؟',
        a: 'يعني دمج التواقيع والتعليقات وحقول النماذج داخل محتوى الصفحة الثابت لمنع أي تعديل أو فقدان عناصر عند الطباعة.',
      },
      {
        q: 'هل يختفي توقيعي أو تعليقاتي عند فتح الملف في بعض المتصفحات دون تسطيح؟',
        a: 'نعم قد يحدث ذلك؛ لذا يُعد التسطيح الخطوة الأساسية لضمان ظهور التواقيع والبيانات دائماً لدى جميع المستلمين.',
      },
      {
        q: 'هل يمكنني فك التسطيح أو تعديل حقول النموذج بعد تنفيذ هذه العملية؟',
        a: 'لا، التسطيح نهائي داخل الملف الناتج؛ لذلك احتفظ دائماً بنسختك الأصلية إذا احتجت لتعديلها لاحقاً.',
      },
      {
        q: 'هل يؤثر التسطيح على وضوح الخطوط العربية أو الصور؟',
        a: 'لا، يتم دمج العناصر بدقة عالية لتحافظ على وضوح القراءة والطباعة الرسمية.',
      },
    ],
    en: [
      {
        q: 'What does flattening a PDF accomplish?',
        a: 'It merges form fields, signatures, and annotations into the static page content so they cannot be altered or dropped.',
      },
      {
        q: 'Why flatten before emailing signed contracts?',
        a: 'Some viewers hide unflattened annotations; flattening guarantees everyone sees the exact signed document.',
      },
      {
        q: 'Can flattened fields be edited later?',
        a: 'No—flattening is permanent on the output copy, so always keep your original editable file separately.',
      },
      {
        q: 'Does flattening preserve crisp Arabic rendering?',
        a: 'Yes, output sheets remain sharp and print-ready.',
      },
    ],
  },
};
