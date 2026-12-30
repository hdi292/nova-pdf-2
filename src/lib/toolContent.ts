import type { ToolDef } from '@/src/lib/toolsRegistry';
import { TOOL_FAQS_A } from '@/src/lib/toolFaqsA';
import { TOOL_FAQS_B } from '@/src/lib/toolFaqsB';

export interface ToolQaItem {
  q: string;
  a: string;
}

export interface ToolRichContent {
  useCases: string[];
  faqs: ToolQaItem[];
}

interface BilingualToolContent {
  ar: ToolRichContent;
  en: ToolRichContent;
}

const SPECIFIC_TOOL_CONTENT: Record<string, BilingualToolContent> = {
  'merge-pdf': {
    ar: {
      useCases: [
        'دمج الفصول والأبحاث الجامعية أو المذكرات المتفرقة في كتاب أو ملف PDF واحد مرتّب.',
        'تجميع الفواتير والإيصالات والعقود الممسوحة ضوئياً في ملف مالي موحّد للأرشفة أو المراجعة.',
        'توحيد مقاس صفحات عدة ملفات مختلفة إلى A4 أثناء الدمج وإضافة صفحة فاصلة عند الحاجة.',
      ],
      faqs: [
        {
          q: 'هل تنخفض جودة النصوص أو الصور بعد دمج ملفات PDF؟',
          a: 'لا، يتم نسخ الصفحات والخطوط والصور بدقتها الأصلية داخل متصفحك دون إعادة ضغط ما لم تختر توحيد المقاس.',
        },
        {
          q: 'كم ملف PDF يمكنني دمجه في المرة الواحدة؟',
          a: 'يمكنك دمج عشرات الملفات في جلسة واحدة حسب ذاكرة جهازك، مع إمكانية سحب الملفات لإعادة ترتيبها قبل الدمج.',
        },
        {
          q: 'هل تُرفع ملفاتي إلى خادم خارجي أثناء الدمج؟',
          a: 'إطلاقاً؛ تتم قراءة جميع الملفات ودمجها محلياً داخل المتصفح ولا تغادر جهازك أبداً.',
        },
        {
          q: 'هل يمكنني دمج ملفات بمقاسات مختلفة (مثل A4 وLetter) في ملف متناسق؟',
          a: 'نعم، فعّل خيار توحيد المقاس إلى A4 ليظهر المستند النهائي متوازناً ومثالياً للطباعة دون قفزات مفاجئة في حجم الصفحة.',
        },
      ],
    },
    en: {
      useCases: [
        'Combine chapters, reports, or lecture handouts into one organized PDF book.',
        'Bundle invoices, receipts, and contracts into a single archive for accounting.',
        'Normalize mixed page dimensions into uniform A4 sheets during the merge.',
      ],
      faqs: [
        {
          q: 'Does merging PDFs reduce text or image sharpness?',
          a: 'No. Pages, fonts, and embedded graphics are copied losslessly right in your browser.',
        },
        {
          q: 'Can I reorder files before merging?',
          a: 'Yes, drag or move uploaded files up and down in the list before clicking merge.',
        },
        {
          q: 'Are my PDFs uploaded to a server?',
          a: 'Never. All merging happens strictly offline inside your browser memory.',
        },
        {
          q: 'Can I combine mixed page sizes like A4 and Letter neatly?',
          a: 'Yes, enable A4 normalization to scale every page uniformly for clean printing.',
        },
      ],
    },
  },
  'compress-pdf': {
    ar: {
      useCases: [
        'تصغير حجم السير الذاتية أو المستندات الرسمية لتوافق حدود الرفع في بوابات التوظيف والجامعات.',
        'تسهيل إرسال الكتب والكتالوجات الكبيرة عبر البريد الإلكتروني أو واتساب مع الحفاظ على وضوح القراءة.',
        'ضغط دفعة من ملفات PDF دفعة واحدة وتنزيلها في أرشيف ZIP منظم.',
      ],
      faqs: [
        {
          q: 'ما الفرق بين الضغط القوي والمتوازن والمخصص؟',
          a: 'القوي يستهدف تقليل الحجم بنسبة 70% فأكثر، والمتوازن يحافظ على أعلى وضوح للصور والرسوم، والمخصص يتيح تحديد الحجم المطلوب بالكيلوبايت.',
        },
        {
          q: 'هل يمكنني ضغط أكثر من ملف PDF معاً؟',
          a: 'نعم، اسحب عدة ملفات معاً وسيتم ضغطها تباعاً مع مؤشر تقدم وتجميعها في ملف ZIP واحد.',
        },
        {
          q: 'لماذا يتوقف الضغط أحياناً مع تنبيه أن الملف مضغوط مسبقاً؟',
          a: 'إذا كان الملف صغيراً ومضغوطاً بأقصى درجة فعلياً، نتجنب إضعاف جودته بلا فائدة ونخبرك بالحجم الفعلي لكل صفحة.',
        },
        {
          q: 'هل يبقى النص قابلاً للنسخ والبحث بعد ضغط ملف PDF؟',
          a: 'نعم في وضع الضغط الهيكلي والمتوازن؛ أما عند تفعيل الضغط القوي جداً بالصور فيتحول الصفحات لصورة لتقليص الحجم لأقصى حد.',
        },
      ],
    },
    en: {
      useCases: [
        'Shrink PDFs to satisfy upload limits on job, visa, and university portals.',
        'Optimize large reports and manuals for faster sharing via email or messaging apps.',
        'Batch compress multiple PDF files at once and download them as a neat ZIP.',
      ],
      faqs: [
        {
          q: 'Which compression mode should I choose?',
          a: 'Use Balanced for sharp text and charts, Strong for maximum size reduction (70%+), or Custom to target a specific KB limit.',
        },
        {
          q: 'Does it support batch compression?',
          a: 'Yes! Drop multiple PDF files together and they will be compressed sequentially into one downloadable ZIP.',
        },
        {
          q: 'Are files sent anywhere to be compressed?',
          a: 'No. Every optimization pass runs locally inside your browser.',
        },
        {
          q: 'Does text remain selectable after compression?',
          a: 'Yes in structural and balanced modes; aggressive image-based targets trade selectability for maximum size savings.',
        },
      ],
    },
  },
  'split-pdf': {
    ar: {
      useCases: [
        'فصل فصول كتاب كبير أو ملزمة دراسية إلى ملفات مستقلة يسهل مشاركتها.',
        'استخراج نطاقات صفحات محددة (مثل 1-5 و 6-12) دفعة واحدة أو فصل الصفحات الفردية عن الزوجية.',
        'تجهيز مستندات ممسوحة دفعة واحدة وتوزيعها على عدة ملفات PDF منفصلة.',
      ],
      faqs: [
        {
          q: 'هل يمكنني التقسيم حسب نطاقات صفحات مختلفة؟',
          a: 'نعم، اختر «نطاقات مخصصة» وأدخل مثل 1-4, 5-10 ليتم استخراج كل نطاق كملف PDF مستقل داخل حزمة ZIP.',
        },
        {
          q: 'هل يمكنني معاينة الأجزاء المقسّمة قبل تحميل حزمة ZIP؟',
          a: 'بالتأكيد؛ تتيح لك المعاينة تصفح كل ملف PDF ناتج داخل الأرشيف أو تمريره لأداة تالية مباشرة.',
        },
        {
          q: 'هل يتغير تنسيق الصفحات بعد التقسيم؟',
          a: 'لا، تُنسخ الصفحات مباشرة بهويتها وخطوطها وأبعادها الأصلية.',
        },
        {
          q: 'هل يمكنني تقسيم الملف إلى أجزاء متساوية (مثل كل 5 صفحات معاً)؟',
          a: 'نعم، اختر وضع التقسيم الثابت وحدّد عدد الصفحات في كل جزء أو افصل الصفحات الفردية عن الزوجية بنقرة واحدة.',
        },
      ],
    },
    en: {
      useCases: [
        'Break long textbooks or manuals into individual chapter PDFs.',
        'Split custom page ranges (e.g., 1-5, 6-10) or separate odd and even pages.',
        'Divide bulk scanned packets into neat standalone PDF documents.',
      ],
      faqs: [
        {
          q: 'Can I preview split files before downloading the ZIP?',
          a: 'Yes. The built-in ZIP preview lets you inspect every generated PDF and even pass it to another tool.',
        },
        {
          q: 'Can I extract custom ranges in one go?',
          a: 'Yes, choose Custom Ranges and type comma-separated ranges such as 1-3, 4-8.',
        },
        {
          q: 'Are original fonts and links preserved?',
          a: 'Yes, pages are copied structurally without rasterization.',
        },
        {
          q: 'Can I split a big book every N pages automatically?',
          a: 'Yes, fixed-interval mode splits the PDF into equal chunks or isolates odd and even pages effortlessly.',
        },
      ],
    },
  },
  'sign-pdf': {
    ar: {
      useCases: [
        'توقيع العقود والخطابات الرسمية واستمارات الموارد البشرية إلكترونياً خلال ثوانٍ.',
        'توليد توقيع خط يد حقيقي من اسمك العربي أو الإنجليزي بعدة أساليب قلم (حبر سائل، جاف، خط عربي).',
        'إضافة توقيع مرسوم يدوياً أو ختم صورة شفافة بدقة مع ضبط الحجم والميل والموضع.',
      ],
      faqs: [
        {
          q: 'كيف تُصاغ التواقيع من اسمي؟',
          a: 'تعمل الأداة على رسم مسارات قلمية حقيقية بحروف اسمك مع الكشيدة والامتدادات والزوايا بأكثر من 16 نمطاً قابلاً للتخصيص.',
        },
        {
          q: 'هل يمكنني تغيير لون الحبر وسُمكه؟',
          a: 'نعم، يمكنك اختيار الحبر الأزرق أو الأسود أو الأخضر أو الداكن والتحكم بالسُمك والميلان ونوع القلم.',
        },
        {
          q: 'هل يُحفظ توقيعي على خوادم خارجية؟',
          a: 'لا، يتم رسم التوقيع ودمجه داخل ملف PDF محلياً على جهازك فقط.',
        },
        {
          q: 'هل يمكنني وضع نفس التوقيع على كل صفحات العقد تلقائياً؟',
          a: 'نعم، يمكنك اختيار صفحة محددة للتوقيع أو تطبيقه دفعة واحدة على جميع صفحات المستند في نفس الموضع.',
        },
      ],
    },
    en: {
      useCases: [
        'Sign contracts, offer letters, and agreements digitally in seconds.',
        'Generate handwritten calligraphy or cursive signatures directly from your typed name.',
        'Draw with your finger/mouse or upload a transparent stamp image onto any page.',
      ],
      faqs: [
        {
          q: 'How does the typed signature generator work?',
          a: 'It renders authentic pen strokes and stylistic flourishes directly from your Arabic or Latin name across multiple pen presets.',
        },
        {
          q: 'Can I place the signature on multiple pages?',
          a: 'Yes, you can choose the target page and exact coordinates directly on the visual preview.',
        },
        {
          q: 'Is my signature stored online?',
          a: 'No. Everything stays inside your browser session and is never uploaded.',
        },
        {
          q: 'Can I pick ink color and pen thickness?',
          a: 'Yes, customize blue, black, dark green, or custom shades along with stroke weight and tilt.',
        },
      ],
    },
  },
  'arabic-fixer': {
    ar: {
      useCases: [
        'إصلاح النصوص العربية المقطّعة أو المعكوسة (المعروفة بمشكلة الترتيب المعكوس) عند نسخها من ملفات PDF قديمة.',
        'تعديل النصوص المستخرجة وتوحيد الهمزات والألف المقصورة وتنسيق الفقرات.',
        'إعادة تصدير المستند بخط عربي واضح ومقروء (Amiri / Cairo) بصيغة PDF أو Word أو TXT.',
      ],
      faqs: [
        {
          q: 'لماذا تظهر الأحرف العربية معكوسة في بعض ملفات PDF؟',
          a: 'تُخزّن بعض البرامج القديمة الحروف بالترتيب البصري لا المنطقي أو بدون جداول Unicode سليمة؛ تعالج هذه الأداة الترتيب والوصل وتدعم OCR للخطوط التالفة.',
        },
        {
          q: 'هل يمكنني تعديل النص يدوياً قبل التصدير؟',
          a: 'نعم، يتوفر محرر نصي وميزة بحث واستبدال مع معاينة التغييرات قبل تصدير PDF.',
        },
        {
          q: 'ما الصيغ المتاحة لتنزيل النص المصحّح؟',
          a: 'يمكنك تنزيل النتيجة كملف PDF منسق أو مستند Word أو نص عادي TXT.',
        },
        {
          q: 'هل تزيل الأداة التشكيل والتطويل (الكشيدة) لتسهيل البحث والنسخ؟',
          a: 'نعم، تتوفر خيارات ذكية لتوحيد الهمزات والألف المقصورة وإزالة التشكيل والكشيدة بنقرة واحدة.',
        },
      ],
    },
    en: {
      useCases: [
        'Fix reversed or disconnected Arabic glyphs extracted from legacy PDFs.',
        'Normalize Arabic letterforms (Hamza, Alef, Ta Marbuta) and search-and-replace quickly.',
        'Re-export clean readable documents as Arabic RTL PDF, Word, or plain text.',
      ],
      faqs: [
        {
          q: 'Why do Arabic characters sometimes reverse when copied from PDFs?',
          a: 'Legacy generators encode glyphs visually instead of logically. This tool reorders and reshapes characters cleanly.',
        },
        {
          q: 'Can I edit the text before exporting?',
          a: 'Yes, you can review, edit, and search/replace page-by-page before generating the final PDF.',
        },
        {
          q: 'Are documents processed offline?',
          a: 'Yes, all Arabic fixing and PDF rendering stay inside your browser.',
        },
        {
          q: 'Can it strip diacritics and kashida elongation marks?',
          a: 'Yes, toggle one-click cleanup for diacritics, kashida, and Hamza normalization.',
        },
      ],
    },
  },
  'smart-report': {
    ar: {
      useCases: [
        'إصدار فواتير وعروض أسعار مبسطة بصيغة PDF مع حساب الضريبة والخصم والإجمالي تلقائياً.',
        'تصميم تقارير تنفيذية وجداول مؤشرات أداء جاهزة للاجتماعات والطباعة بضغطة زر.',
        'إنشاء صفحات غلاف احترافية للأبحاث والكتب والتقارير الجامعية بأكثر من تصميم.',
      ],
      faqs: [
        {
          q: 'ما القوالب المتوفرة داخل هذه الأداة؟',
          a: 'تحتوي على 3 قوالب جاهزة: التقرير التنفيذي الرسمي، الفاتورة / عرض السعر المبسطة، وصفحة الغلاف الاحترافية.',
        },
        {
          q: 'هل تحسب الفاتورة الضريبة والإجمالي تلقائياً؟',
          a: 'نعم، أدخل الكميات والأسعار ونسبة الضريبة والخصم ليتم حساب المجموع الفرعي والإجمالي المستحق فوراً.',
        },
        {
          q: 'هل تدعم القوالب الاتجاه العربي RTL والإنجليزي LTR؟',
          a: 'نعم، يمكنك التبديل بين RTL وLTR واختيار لون الهوية المناسب مع معاينة حية مطابقة للطباعة.',
        },
        {
          q: 'هل يمكنني إضافة شعار مؤسستي أو ملاحظات الدفع أسفل الفاتورة؟',
          a: 'نعم، يمكنك تخصيص اسم الشركة، الشعار، تفاصيل العميل، وشروط السداد لتصدر الفاتورة بصيغة PDF احترافية.',
        },
      ],
    },
    en: {
      useCases: [
        'Generate clean PDF invoices and quotes with automatic subtotal, discount, and tax math.',
        'Build executive summary reports with KPI tables ready for meetings or print.',
        'Design polished cover pages for academic papers, manuals, and business proposals.',
      ],
      faqs: [
        {
          q: 'Which templates are included?',
          a: 'You can switch between an Executive Report, a Simple Invoice/Quote calculator, and a stylized Cover Page.',
        },
        {
          q: 'Does the invoice calculate tax and totals automatically?',
          a: 'Yes, enter item quantities, unit prices, discount, and tax percentage for instant live calculation.',
        },
        {
          q: 'Can I toggle RTL and LTR layouts?',
          a: 'Yes, switch between RTL and LTR at any time with live A4 preview.',
        },
        {
          q: 'Can I customize branding colors and payment notes?',
          a: 'Yes, set accent colors, organization details, and footer terms before exporting your PDF.',
        },
      ],
    },
  },
  'protect-pdf': {
    ar: {
      useCases: [
        'قفل المستندات المالية والهويات والعقود بكلمة مرور قياسية قبل إرسالها بالبريد أو الواتساب.',
        'تشفير ملفات حساسة بخزنة AES-256 تحفظ النسخة الأصلية 100% دون أي تغيير في الجودة.',
        'حماية دفعة من ملفات PDF بكلمة مرور واحدة وتنزيلها في أرشيف ZIP.',
      ],
      faqs: [
        {
          q: 'ما الفرق بين القفل القياسي وخزنة AES-256؟',
          a: 'القفل القياسي يفتح في كل قارئات PDF والمتصفحات بكلمة مرور إنجليزية، بينما خزنة AES-256 تحفظ الملف الأصلي حرفياً وتدعم كلمات المرور العربية وتُفك عبر أداة فك الحماية.',
        },
        {
          q: 'هل يمكنني قفل أكثر من ملف دفعة واحدة؟',
          a: 'نعم، اختر عدة ملفات PDF معاً ليتم قفلها وتجميعها في أرشيف ZIP واحد.',
        },
        {
          q: 'ماذا لو نسيت كلمة المرور؟',
          a: 'لأسباب أمنية لا نحتفظ بأي نسخ أو كلمات مرور على خوادمنا، لذا احتفظ بكلمة المرور في مكان آمن.',
        },
        {
          q: 'هل تمنع الحماية أيضاً طباعة أو نسخ نصوص الملف؟',
          a: 'في القفل القياسي يُطلب إدخال كلمة المرور لفتح الملف نفسه ومشاهدته، وفي خزنة AES-256 يُشفّر الملف بالكامل ولا يُفتح إطلاقاً دون الكلمة الصحيحة.',
        },
      ],
    },
    en: {
      useCases: [
        'Lock sensitive contracts, bank statements, and IDs before sharing.',
        'Encrypt exact lossless PDFs inside an AES-256 vault with full Unicode password support.',
        'Batch password-protect multiple PDFs in one run into a ZIP download.',
      ],
      faqs: [
        {
          q: 'What is the difference between Standard Lock and AES-256 Vault?',
          a: 'Standard Lock uses universal PDF viewer passwords (ASCII), while AES-256 Vault wraps your untouched original file with strong encryption.',
        },
        {
          q: 'Can I lock multiple PDFs at once?',
          a: 'Yes. Upload multiple PDFs to protect them in batch and download a single ZIP file.',
        },
        {
          q: 'Can you recover a lost password?',
          a: 'No—everything is encrypted locally in your browser without storing passwords or files on any server.',
        },
        {
          q: 'Does AES-256 Vault support Arabic passwords?',
          a: 'Yes, full Unicode passwords work cleanly in AES-256 Vault mode.',
        },
      ],
    },
  },
  'ai-summarize': {
    ar: {
      useCases: [
        'تلخيص الكتب والأوراق البحثية والتقارير الطويلة إلى ملخص PDF منظم يشمل الفكرة المحورية والنقاط الرئيسية.',
        'مراجعة المواد الدراسية بسرعة عبر استخراج التعاريف وأسئلة المراجعة في ملف PDF قابل للطباعة.',
        'معالجة الملفات العربية المصوّرة أو تالفة الخط تلقائياً عبر OCR قبل إنشاء الملخص.',
      ],
      faqs: [
        {
          q: 'هل يدعم التلخيص النصوص العربية المصوّرة (Scanned PDF)؟',
          a: 'نعم، عند اكتشاف صفحات مصوّرة أو خط تالف يتم استخراج النص تلقائياً عبر محرك OCR المدمج.',
        },
        {
          q: 'هل يتم إرسال ملف PDF نفسه إلى خادم خارجي؟',
          a: 'لا يغادر ملف PDF جهازك أبداً؛ في الوضع المحلي يعمل التحليل بالكامل في المتصفح، وفي وضع الذكاء الاصطناعي يُرسل مقتطف نصي مستخرج فقط.',
        },
        {
          q: 'هل أستطيع تخصيص طول وشكل ملف التلخيص PDF؟',
          a: 'نعم، يمكنك اختيار قالب التصميم، عدد الصفحات المقترح، والأقسام المطلوبة قبل التصدير.',
        },
        {
          q: 'هل يمكنني تلخيص نطاق صفحات معين من كتاب ضخم فقط؟',
          a: 'نعم، حدّد نطاق الصفحات المطلوب (مثل الفصل الأول) لتسريع الاستخراج والتركيز على المعلومات المهمة فقط.',
        },
      ],
    },
    en: {
      useCases: [
        'Condense lengthy research papers and manuals into a structured PDF summary.',
        'Generate study sheets containing key definitions, takeaways, and review questions.',
        'Automatically OCR scanned or broken-font Arabic PDFs before summarizing.',
      ],
      faqs: [
        {
          q: 'Does it work on scanned PDFs?',
          a: 'Yes, built-in OCR automatically extracts text from scanned pages or damaged font encodings.',
        },
        {
          q: 'Is my PDF file uploaded?',
          a: 'No PDF binary ever leaves your device. Only extracted text is sent if you explicitly run the AI summarization mode.',
        },
        {
          q: 'What export formats are available?',
          a: 'You can preview and download the formatted summary as PDF or plain TXT.',
        },
        {
          q: 'Can I summarize just one chapter or page range?',
          a: 'Yes, specify a custom page range to keep summaries fast and tightly focused.',
        },
      ],
    },
  },
  'translate-pdf': {
    ar: {
      useCases: [
        'ترجمة العقود أو الأبحاث الإنجليزية والفرنسية إلى العربية مع معاينة وتعديل أي سطر قبل التصدير.',
        'إنشاء نسخة ثنائية اللغة (النص الأصلي والترجمة جنباً إلى جنب) للدراسة والمقارنة.',
        'تصدير المستند المترجم مباشرة كملف PDF منسق يدعم اتجاه RTL أو ملف TXT.',
      ],
      faqs: [
        {
          q: 'ما البيانات التي تغادر المتصفح أثناء الترجمة؟',
          a: 'ملف PDF نفسه يبقى داخل جهازك، ويُرسل النص المستخرج فقط لخدمة الترجمة الآلية لإرجاع النص المترجم.',
        },
        {
          q: 'هل يمكنني تعديل الترجمة قبل حفظ ملف PDF؟',
          a: 'نعم، تظهر لك الترجمة في محرر مرن لتنقيح أي جملة قبل إنشاء ملف PDF النهائي.',
        },
        {
          q: 'هل تدعم الأداة التصدير ثنائي اللغة؟',
          a: 'نعم، يمكنك اختيار ملف مترجم فقط أو ملف ثنائي اللغة يعرض النص الأصلي مع الترجمة.',
        },
        {
          q: 'ماذا أفعل إذا كان المستند الأجنبي عبارة عن صور ممسوحة ضوئياً؟',
          a: 'فعّل قراءة OCR المدمجة ليتم استخراج النص من الصور أولاً ثم ترجمته إلى لغتك المختارة تلقائياً.',
        },
      ],
    },
    en: {
      useCases: [
        'Translate foreign reports or research papers into Arabic or 10+ other languages.',
        'Create side-by-side bilingual PDFs for study and legal review.',
        'Review and polish translated paragraphs before exporting to clean RTL/LTR PDF.',
      ],
      faqs: [
        {
          q: 'What is sent externally when translating?',
          a: 'The PDF file stays on your device; only extracted text snippets are sent to translate the copy.',
        },
        {
          q: 'Can I edit the translation before exporting PDF?',
          a: 'Yes, you can modify translated lines directly before building the output document.',
        },
        {
          q: 'Can I produce a bilingual document?',
          a: 'Yes, choose bilingual export to keep original and translated text together.',
        },
        {
          q: 'Does it translate scanned PDFs too?',
          a: 'Yes, built-in OCR reads scanned text before passing snippets to translation.',
        },
      ],
    },
  },
  'extract-tables': {
    ar: {
      useCases: [
        'تحويل الجداول المالية والفواتير وكشوف الحسابات من ملفات PDF إلى جداول Excel منسّقة قابلة للجمع والحساب.',
        'استخراج الجداول من ملفات PDF المصوّرة أو ذات الخط العربي المعكوس تلقائياً عبر القراءة البصرية المكانية (OCR).',
        'تعديل الخلايا وعكس الأعمدة ودمج الجداول الممتدة عبر عدة صفحات مع حساب المجموع والمتوسط للأعمدة الرقمية فوراً.',
      ],
      faqs: [
        {
          q: 'هل تدعم الأداة الجداول المصوّرة أو ملفات PDF ذات الخط العربي التالف؟',
          a: 'نعم، تكتشف الأداة الصفحات المصوّرة أو تالفة الترميز تلقائياً وتستخدم محرك OCR المكاني لقراءة كل خلية في موقعها الصحيح.',
        },
        {
          q: 'ماذا أفعل إذا ظهرت الأعمدة معكوسة أو احتوت بعض الخلايا على فراغات؟',
          a: 'تقوم الأداة بمحاذاة الأعمدة حسب الإحداثيات لحفظ الخلايا الفارغة بدقة، ويمكنك بضغطة زر «عكس الأعمدة» أو «تنظيف الفراغات» وتعديل أي خلية مباشرة.',
        },
        {
          q: 'ما الصيغ التي يمكنني تصدير الجداول إليها؟',
          a: 'يمكنك الحفظ بصيغة Excel (.xlsx) باتجاه RTL وعرض أعمدة تلقائي، أو CSV متوافق مع العربية (UTF-8 BOM)، أو النسخ المباشر للصق في Excel، أو JSON وMarkdown.',
        },
        {
          q: 'هل يمكنني دمج جدول واحد مقسّم عبر عدة صفحات في جدول موحّد؟',
          a: 'نعم، فعّل خيار دمج الجداول المتتالية ليُجمع كل كشف أو قائمة طويلة في جدول واحد مستمر جاهز للفرز والتحليل.',
        },
      ],
    },
    en: {
      useCases: [
        'Convert invoices, bank statements, and financial reports from PDF into structured Excel workbooks.',
        'Extract tables from scanned PDFs or broken Arabic fonts automatically using spatial OCR.',
        'Edit cells inline, merge multi-page continuation tables, flip RTL/LTR columns, and view instant column sums and averages.',
      ],
      faqs: [
        {
          q: 'Does it work on scanned PDFs or garbled Arabic text?',
          a: 'Yes. The extractor automatically detects scanned or garbled pages and switches to spatial OCR to keep every cell in its column.',
        },
        {
          q: 'How are blank cells and RTL columns handled?',
          a: 'Columns are clustered by X-coordinates so blank cells stay aligned, and you can flip columns or clean Arabic text with one click.',
        },
        {
          q: 'Which export formats are supported?',
          a: 'Export to formatted .xlsx (with RTL sheet view & auto column widths), UTF-8 BOM .csv, clipboard TSV for pasting into Sheets/Excel, JSON, or Markdown.',
        },
        {
          q: 'Can continuation tables spanning pages be merged?',
          a: 'Yes, combine split multi-page tables into one continuous sheet with live column totals.',
        },
      ],
    },
  },
  'generate-questions': {
    ar: {
      useCases: [
        'تحويل الكتب والمذكرات الدراسية إلى اختبارات تفاعلية (اختيار متعدد، صح/خطأ، أكمل الفراغ، ومقالي) مع الشرح الفوري.',
        'معالجة ملفات PDF المصوّرة أو ذات الحروف العربية المعكوسة تلقائياً عبر OCR قبل صياغة الأسئلة.',
        'مذاكرة الدروس بوضع بطاقات المراجعة (Flashcards) أو طباعة ورقة اختبار PDF جاهزة مع أو بدون نموذج الإجابة.',
      ],
      faqs: [
        {
          q: 'لماذا قد تظهر الحروف غريبة في بعض الملفات وكيف تعالجها الأداة؟',
          a: 'بعض ملفات PDF تستخدم ترميز خط قديم يفسد الأحرف عند النسخ؛ تكتشف الأداة ذلك تلقائياً وتفعّل القراءة البصرية (OCR) لاستخراج النص العربي السليم قبل توليد الأسئلة.',
        },
        {
          q: 'هل يمكنني طباعة ورقة اختبار للطلاب بدون إجابات؟',
          a: 'نعم، يمكنك إزالة علامة «تضمين نموذج الإجابة» ثم إنشاء ملف PDF منظم يحتوي على الأسئلة وحقول الاسم والدرجة.',
        },
        {
          q: 'ما الفرق بين التوليد بالذكاء الاصطناعي والوضع المحلي؟',
          a: 'التوليد بالذكاء الاصطناعي يصوغ أسئلة فهم واستنتاج عميقة بخيارات ذكية وشرح تفصيلي، بينما الوضع المحلي يعمل 100% داخل المتصفح دون إرسال أي نص.',
        },
        {
          q: 'هل يمكنني تصدير بطاقات المراجعة لتطبيقات Anki أو Quizlet؟',
          a: 'نعم، يمكنك تنزيل بطاقات CSV بترميز UTF-8 متوافق مع العربية أو حفظ الأسئلة بصيغة PDF أو TXT أو JSON.',
        },
      ],
    },
    en: {
      useCases: [
        'Turn study textbooks and PDF notes into interactive quizzes (MCQ, True/False, Fill-in-blank, and Essay) with instant grading.',
        'Automatically repair scanned or broken-font Arabic PDFs via built-in OCR before building questions.',
        'Review with interactive Flashcards or print clean PDF worksheets with or without an attached Answer Key.',
      ],
      faqs: [
        {
          q: 'How does the tool handle scanned or garbled Arabic PDFs?',
          a: 'It automatically detects corrupted font encodings and scanned pages, running local OCR to recover clean readable text before generating questions.',
        },
        {
          q: 'Can I print a student exam sheet without the answers?',
          a: 'Yes, simply uncheck "Include Answer Key in PDF" to export a clean printable test sheet with name and score fields.',
        },
        {
          q: 'Can I export flashcards for Anki or Quizlet?',
          a: 'Yes, you can download UTF-8 BOM CSV flashcards alongside PDF, TXT, and JSON formats.',
        },
        {
          q: 'What is the difference between AI and Local modes?',
          a: 'AI mode crafts deeper comprehension questions with explanations, while Local mode stays 100% offline inside your browser.',
        },
      ],
    },
  },
};

function buildCategoryFallback(tool: ToolDef): BilingualToolContent {
  const isBatchable =
    tool.multiple ||
    ['compress-pdf', 'rotate-pdf', 'grayscale-pdf', 'resize-pdf', 'protect-pdf'].includes(
      tool.slug
    );

  const arUseCasesByCat: Record<ToolDef['category'], string[]> = {
    تنظيم: [
      `تجهيز مستندات العمل والدراسة عبر ${tool.name} دون تثبيت برامج إضافية.`,
      'إعادة هيكلة الملفات الطويلة قبل الطباعة أو الأرشفة أو المشاركة عبر البريد الإلكتروني.',
      'تمرير النتيجة مباشرة إلى أداة الضغط أو الحماية عبر التسلسل الذكي بعد الإتمام.',
    ],
    تحرير: [
      `إجراء التعديلات المباشرة باستخدام ${tool.name} بوضوح عربي كامل وخطوط احترافية.`,
      'تحسين مظهر المستندات الرسمية قبل إرسالها للجهات أو العملاء.',
      'معاينة كل صفحة من النتيجة النهائية للتأكد من الدقة قبل التحميل.',
    ],
    تحويل: [
      `تحويل الملفات بسرعة ودقة عبر ${tool.name} لتتوافق مع برامج الأوفيس أو الويب أو الطباعة.`,
      'الحفاظ على سلامة النصوص العربية واتجاهها RTL في الملفات المحوّلة.',
      'تصدير النتائج مباشرة أو الانتقال لأداة لاحقة لإكمال سير العمل في المتصفح.',
    ],
    أمان: [
      `حماية الخصوصية وتطبيق ${tool.name} محلياً على المستندات السرية والحساسة.`,
      'تجهيز ملفات آمنة وغير قابلة للتعديل قبل النشر أو المشاركة الخارجية.',
      'التأكد بصرياً من النتيجة داخل شاشة المعاينة قبل تنزيل النسخة النهائية.',
    ],
    إنشاء: [
      `بناء مستندات احترافية عبر ${tool.name} وتصديرها فوراً بصيغة PDF واضحة للطباعة.`,
      'تخصيص الألوان والخطوط والاتجاه RTL/LTR بما يناسب الهوية الشخصية أو المؤسسية.',
      'ضغط الناتج أو حمايته بكلمة مرور مباشرة بعد المعاينة بخطوة واحدة.',
    ],
    عربي: [
      `معالجة مشاكل الخطوط واتجاه الكتابة العربية في المستندات عبر ${tool.name}.`,
      'تحسين قابلية قراءة ونسخ النصوص العربية قبل الأرشفة أو إعادة التصدير.',
      'إنتاج مستندات PDF وWord متوافقة تماماً مع اللغة العربية.',
    ],
    'ذكاء اصطناعي': [
      `استثمار ${tool.name} لاستخلاص المعلومات الجوهرية وتسريع القراءة والمراجعة.`,
      'تنظيم المحتوى المطوّل في مخرجات واضحة ومنسّقة تدعم العربية والإنجليزية.',
      'معاينة النتائج وتحميلها أو متابعة العمل عليها في الأدوات الأخرى بسهولة.',
    ],
  };

  const enUseCasesByCat: Record<ToolDef['category'], string[]> = {
    تنظيم: [
      'Organize study materials, contracts, and packets cleanly without desktop software.',
      'Prepare multi-page documents for balanced printing, sharing, or archiving.',
      'Chain the result directly to compression or password protection in one click.',
    ],
    تحرير: [
      'Polish visual layout, annotations, or page styling right inside your browser.',
      'Prepare client-ready documents with clean Arabic RTL & English LTR typography.',
      'Inspect every page in the built-in preview before saving.',
    ],
    تحويل: [
      'Convert documents accurately for Office workflows, web publishing, or printing.',
      'Preserve crisp text alignment and Arabic RTL readability across formats.',
      'Chain converted files into editing or security tools seamlessly.',
    ],
    أمان: [
      'Safeguard confidential files locally before distributing externally.',
      'Lock or sanitize documents without uploading private data to remote servers.',
      'Verify every secured page visually inside the preview pane prior to download.',
    ],
    إنشاء: [
      'Author print-ready PDF documents directly in your browser with live preview.',
      'Customize colors, typography, and RTL/LTR direction to match your brand.',
      'Hand off generated PDFs immediately to compress, sign, or protect.',
    ],
    عربي: [
      'Repair broken Arabic character order and glyph shaping from older PDFs.',
      'Standardize and edit extracted Arabic copy cleanly before re-exporting.',
      'Produce reliable RTL PDF and text outputs in seconds.',
    ],
    'ذكاء اصطناعي': [
      'Analyze and summarize dense PDF documents rapidly for faster study or review.',
      'Extract key structure and insights in clean bilingual formats.',
      'Preview and export formatted results in a single workspace.',
    ],
  };

  return {
    ar: {
      useCases: arUseCasesByCat[tool.category],
      faqs: [
        {
          q: `هل تعمل أداة ${tool.name} مجاناً وبخصوصية كاملة؟`,
          a:
            tool.slug === 'translate-pdf' || tool.slug === 'ai-summarize'
              ? 'ملفك الأصلي لا يغادر متصفحك أبداً؛ وتتم معظم العمليات محلياً داخل جهازك مع تنبيه واضح عند إرسال نص مستخرج فقط.'
              : 'نعم، الأداة مجانية تماماً وتعمل 100% محلياً داخل متصفحك دون رفع ملفاتك إلى أي خادم.',
        },
        {
          q: isBatchable
            ? 'هل تدعم الأداة معالجة أكثر من ملف في وقت واحد؟'
            : 'هل يمكنني معاينة الملف قبل التحميل ومتابعة التعديل بأداة أخرى؟',
          a: isBatchable
            ? 'نعم، يمكنك رفع عدة ملفات معاً ليتم تنفيذها تباعاً وحفظها في أرشيف ZIP مع إمكانية معاينة كل ملف.'
            : 'بالتأكيد، تعرض المنصة معاينة فورية للنتيجة مع أزرار تسلسل ذكي لتمرير الملف للأداة التالية مباشرة.',
        },
        {
          q: 'هل تعمل الأداة على الهاتف والكمبيوتر دون تثبيت برامج؟',
          a: 'نعم، تم تصميم Nova PDF ليعمل بسلاسة عبر متصفحات الهاتف والكمبيوتر وبواجهة عربية سريعة وخفيفة.',
        },
      ],
    },
    en: {
      useCases: enUseCasesByCat[tool.category],
      faqs: [
        {
          q: 'Is this tool free and private to use?',
          a:
            tool.slug === 'translate-pdf' || tool.slug === 'ai-summarize'
              ? 'Your PDF file never leaves your browser; only extracted text snippets are sent if you invoke external AI or translation actions.'
              : 'Yes, it is 100% free and processes files locally inside your browser without uploading them.',
        },
        {
          q: isBatchable
            ? 'Can I process multiple files in one batch?'
            : 'Can I preview the output and continue in another tool?',
          a: isBatchable
            ? 'Yes, drop multiple files to batch-process them sequentially with a live progress indicator and ZIP download.'
            : 'Yes, you get an instant preview plus 1-click workflow handoff buttons to continue editing in the next logical tool.',
        },
        {
          q: 'Does it work on both mobile and desktop browsers?',
          a: 'Yes, Nova PDF runs cleanly across modern mobile and desktop browsers with full RTL and LTR support.',
        },
      ],
    },
  };
}

const EXTRA_TOOL_FAQS = {
  ...TOOL_FAQS_A,
  ...TOOL_FAQS_B,
};

export function getToolRichContent(tool: ToolDef, lang: string): ToolRichContent {
  const custom = SPECIFIC_TOOL_CONTENT[tool.slug];
  const bundle = custom ?? buildCategoryFallback(tool);
  const specificFaqs = EXTRA_TOOL_FAQS[tool.slug];
  const isAr = lang === 'ar';
  const base = isAr ? bundle.ar : bundle.en;
  if (specificFaqs) {
    return {
      useCases: base.useCases,
      faqs: isAr ? specificFaqs.ar : specificFaqs.en,
    };
  }
  return base;
}
