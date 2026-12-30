import type { ToolQaItem } from '@/src/lib/toolContent';

export interface BilingualFaqs {
  ar: ToolQaItem[];
  en: ToolQaItem[];
}

export const TOOL_FAQS_B: Record<string, BilingualFaqs> = {
  'pdf-to-images': {
    ar: [
      {
        q: 'ما صيغ الصور التي يمكنني تحويل صفحات PDF إليها؟',
        a: 'اختر PNG للحصول على نصوص حادة وجودة بلا فقدان، أو JPG لأحجام ملفات أصغر مناسبة للمشاركة السريعة.',
      },
      {
        q: 'كيف أختار الدقة المناسبة (DPI) للطباعة أم للواتساب؟',
        a: 'دقة 150 DPI ممتازة للشاشات والمشاركة، بينما 220–300 DPI تضمن صوراً فائقة الوضوح للطباعة والتكبير.',
      },
      {
        q: 'هل يمكنني معاينة وتحميل صفحة محددة دون تحميل كل الصور؟',
        a: 'نعم، يمكنك معاينة الصفحات الناتجة أو تحديد نطاق معين ثم تحميلها كصور منفردة أو داخل حزمة ZIP.',
      },
      {
        q: 'ماذا يحدث إذا كان ملف PDF يحتوي على أكثر من 50 صفحة؟',
        a: 'تُحوَّل الصفحات تدريجياً مع مؤشر تقدم واضح لضمان استقرار ذاكرة الهاتف؛ ويُنصح بتقسيم الدقة إذا كان الهاتف محدود الذاكرة.',
      },
    ],
    en: [
      {
        q: 'Which image formats are available?',
        a: 'Choose PNG for crisp lossless text or JPG for smaller, share-friendly images.',
      },
      {
        q: 'What DPI should I pick for printing vs sharing?',
        a: '150 DPI looks great on screens and messaging apps, while 220–300 DPI delivers sharp print quality.',
      },
      {
        q: 'Can I convert just a few selected pages?',
        a: 'Yes. Specify a page range and preview outputs individually or download the full ZIP.',
      },
      {
        q: 'How does it handle large PDFs on mobile?',
        a: 'Pages render sequentially with memory cleanup and a live progress bar to avoid crashing mobile browsers.',
      },
    ],
  },
  'images-to-pdf': {
    ar: [
      {
        q: 'هل يمكنني ترتيب الصور قبل دمجها في ملف PDF؟',
        a: 'نعم، اسحب الصور أو حرّكها لأعلى وأسفل لضبط التسلسل الدقيق لكل صفحة قبل إنشاء الملف النهائي.',
      },
      {
        q: 'ما صيغ الصور التي تقبلها الأداة؟',
        a: 'تقبل صور JPG وPNG وWebP من الكاميرا أو معرض الصور مع تصحيح اتجاهها تلقائياً عند الإمكان.',
      },
      {
        q: 'هل يمكن توحيد جميع الصور داخل مقاس A4 مع هوامش متناسقة؟',
        a: 'نعم، اختر مقاس الصفحة (A4 أو Letter أو مطابق للصورة) والاتجاه والهامش لضمان ملف جاهز للطباعة.',
      },
      {
        q: 'هل تُضغط الصور بشدة فتفقد وضوح المستندات المصوّرة؟',
        a: 'تتحكم الأداة بجودة متوازنة تحافظ على قراءة النصوص بوضوح تام، ويمكنك بعدها ضغط الملف أكثر إذا رغبت.',
      },
    ],
    en: [
      {
        q: 'Can I reorder photos before building the PDF?',
        a: 'Yes. Arrange images in any sequence before clicking convert to match your desired page order.',
      },
      {
        q: 'Which photo formats are supported?',
        a: 'Drop JPG, PNG, or WebP files directly from your camera roll or desktop folders.',
      },
      {
        q: 'Can all photos be fitted onto uniform A4 sheets?',
        a: 'Yes, choose A4, Letter, or Fit-to-Image along with portrait/landscape orientation and clean margins.',
      },
      {
        q: 'Do scanned notes remain sharp?',
        a: 'Yes, balanced encoding preserves crisp text legibility without bloating the final PDF.',
      },
    ],
  },
  'pdf-to-text': {
    ar: [
      {
        q: 'ماذا لو خرج النص العربي مفككاً أو معكوساً عند الاستخراج؟',
        a: 'فعّل خيار إصلاح النص العربي أو مرّر الملف لأداة «مصحح النص العربي» وOCR لإصلاح ملفات الخطوط التالفة تلقائياً.',
      },
      {
        q: 'هل يدعم استخراج النص من صفحات ممسوحة ضوئياً (صور)؟',
        a: 'الصفحات النصية تُستخرج فوراً، أما الصفحات المصوّرة فتُقرأ عبر محرك OCR المدمج لاسترجاع كلماتها بدقة.',
      },
      {
        q: 'هل يمكنني نسخ النص مباشرةً أو تصديره بملف TXT؟',
        a: 'نعم، يمكنك نسخ كامل النص بضغطة واحدة أو تنزيله كملف نصي بترميز UTF-8 متوافق مع العربية.',
      },
      {
        q: 'هل يحافظ الاستخراج على الفواصل بين الصفحات؟',
        a: 'نعم، يمكنك إدراج علامة رقم كل صفحة بين الفقرات لتسهيل البحث والاقتباس من المستند الأصلي.',
      },
    ],
    en: [
      {
        q: 'What if extracted Arabic text looks reversed?',
        a: 'Use the built-in Arabic fixing pass—or OCR for broken-CMap PDFs—to restore proper logical order.',
      },
      {
        q: 'Can it extract text from scanned image PDFs?',
        a: 'Yes. Selectable text extracts immediately, while scanned pages can be processed through OCR.',
      },
      {
        q: 'Can I copy to clipboard or save as UTF-8 TXT?',
        a: 'Both options are available with instant preview and clean encoding for Arabic and English.',
      },
      {
        q: 'Are page breaks marked in the output?',
        a: 'Yes, page markers help you trace every extracted quote back to its original page number.',
      },
    ],
  },
  'pdf-to-word': {
    ar: [
      {
        q: 'هل ملف Word (.docx) الناتج قابل للتعديل بحرية في Microsoft Word؟',
        a: 'نعم، يُبنى مستند DOCX حقيقي يمكنك تعديل فقراته وعناوينه وتغيير خطوطه وحفظه مباشرة.',
      },
      {
        q: 'كيف يتعامل التحويل مع اتجاه اللغة العربية RTL؟',
        a: 'تضبط الأداة اتجاه الفقرات تلقائياً من اليمين إلى اليسار للغة العربية مع الحفاظ على النصوص الإنجليزية LTR.',
      },
      {
        q: 'ماذا أفعل إذا كان ملف PDF أصلاً صوراً ممسوحة ضوئياً؟',
        a: 'فعّل وضع OCR المدمج ليتم تحويل الصور إلى نص عربي/إنجليزي قابل للتحرير داخل ملف Word.',
      },
      {
        q: 'هل يُحتفظ بالتصميم المعقد متعدد الأعمدة حرفياً؟',
        a: 'تُحافظ الأداة على البنية الأساسية والفقرات والجداول بأفضل صورة عملية قابلة للتعديل، وقد تحتاج التصاميم الفنية لضبط طفيف.',
      },
    ],
    en: [
      {
        q: 'Is the exported .docx genuinely editable in Word?',
        a: 'Yes, it creates a real DOCX file whose paragraphs, headings, and runs you can edit freely in Word or Google Docs.',
      },
      {
        q: 'Does it preserve Arabic RTL paragraph direction?',
        a: 'Yes. Arabic sections are formatted right-to-left while English sections stay left-to-right.',
      },
      {
        q: 'What if the source PDF is scanned?',
        a: 'Enable OCR to recognize scanned text first so the resulting Word document is editable.',
      },
      {
        q: 'Are multi-column magazine layouts identical?',
        a: 'Core structure, text flow, and simple tables convert cleanly; intricate poster layouts may need minor touch-ups.',
      },
    ],
  },
  'pdf-to-excel': {
    ar: [
      {
        q: 'كيف تحافظ الأداة على الأعمدة والصفوف عند تحويل كشوف الحساب أو الفواتير؟',
        a: 'تحلل مواقع الكلمات أفقياً وعمودياً بالإحداثيات وتضع كل قيمة في خليتها الصحيحة مع حفظ الخلايا الفارغة.',
      },
      {
        q: 'هل تعمل الأرقام والمبالغ بصيغة رقمية قابلة للجمع داخل Excel؟',
        a: 'نعم، تُنظَّف القيم الرقمية بحيث يمكنك تطبيق دوال SUM وAVERAGE مباشرةً داخل Excel دون إعادة كتابتها.',
      },
      {
        q: 'ماذا لو احتوى الملف على عدة جداول عبر صفحات مختلفة؟',
        a: 'يمكنك حفظ كل جدول في ورقة مستقلة أو تصدير الملف الكامل بصيغة XLSX متوافقة مع اتجاه الورقة العربي RTL.',
      },
      {
        q: 'هل يدعم التحويل تصدير CSV عربي يفتح دون رموز غريبة؟',
        a: 'نعم، يُصدَّر ملف CSV بترميز UTF-8 BOM لضمان فتح الأسماء العربية بشكل سليم في Microsoft Excel.',
      },
    ],
    en: [
      {
        q: 'How are table columns and blank cells kept aligned?',
        a: 'Spatial X/Y coordinate clustering maps each token to its true column while preserving empty cells.',
      },
      {
        q: 'Are extracted numbers ready for Excel formulas?',
        a: 'Yes. Numeric values export cleanly so SUM and AVERAGE formulas work right away.',
      },
      {
        q: 'Can tables spanning several pages be exported together?',
        a: 'Yes, export multi-sheet XLSX workbooks with RTL sheet support when Arabic is detected.',
      },
      {
        q: 'Does CSV export prevent garbled Arabic characters in Excel?',
        a: 'Yes, UTF-8 with BOM is included so Excel opens Arabic columns cleanly.',
      },
    ],
  },
  'pdf-to-html': {
    ar: [
      {
        q: 'لماذا يُعد تحويل PDF إلى HTML مفيداً لمواقع الويب والمدونات؟',
        a: 'يجعل المحتوى متجاوباً على شاشات الجوال، وقابلاً للفهرسة في محركات البحث، وأسهل للنسخ والتنسيق مقارنةً بملف PDF جامد.',
      },
      {
        q: 'هل يضبط ملف HTML الناتج اتجاه RTL تلقائياً للمستندات العربية؟',
        a: 'نعم، يُكتشف النص العربي تلقائياً لإضافة dir="rtl" وخطوط واضحة متناسقة على جميع المتصفحات.',
      },
      {
        q: 'هل ملف HTML الناتج آمن ونظيف من أي شيفرات خبيثة؟',
        a: 'نعم، تُنَقّى جميع النصوص والروابط وتُبنى في ملف HTML مستقل لا يحتوي على أي سكريبتات خارجية.',
      },
      {
        q: 'هل يمكنني معاينة صفحة الويب الناتجة قبل تنزيلها؟',
        a: 'بالتأكيد، يمكنك استعراض المحتوى المنسق ونسخ الشيفرة أو تنزيل ملف HTML جاهز للاستخدام.',
      },
    ],
    en: [
      {
        q: 'Why convert PDF documents to HTML?',
        a: 'HTML reflows gracefully on mobile screens, indexes better in search engines, and embeds easily inside blogs and portals.',
      },
      {
        q: 'Is RTL direction set automatically for Arabic PDFs?',
        a: 'Yes. Arabic content automatically receives dir="rtl" styling and clean readable typography.',
      },
      {
        q: 'Is the generated HTML clean and safe?',
        a: 'Yes. Text is properly escaped into self-contained HTML without untrusted scripts.',
      },
      {
        q: 'Can I preview or copy the HTML output?',
        a: 'Yes, inspect the rendered layout right away and download a standalone .html file.',
      },
    ],
  },
  'html-to-pdf': {
    ar: [
      {
        q: 'هل يمكنني لصق شيفرة HTML مباشرةً أم يجب رفع ملف .html؟',
        a: 'كلاهما متاح؛ يمكنك رفع ملف HTML جاهز أو لصق الشيفرة مباشرة في المحرر ورؤية معاينتها الحية.',
      },
      {
        q: 'هل تُطبع الجداول وتنسيقات CSS والألوان داخل ملف PDF الناتج؟',
        a: 'نعم، تدعم الأداة الجداول، العناوين، القوائم، والألوان الأساسية مع تقسيم تلقائي أنيق على صفحات A4.',
      },
      {
        q: 'هل تتعامل الأداة مع النصوص العربية والاتجاه RTL؟',
        a: 'نعم، يمكنك فرض اتجاه RTL وتضمين خطوط Cairo/Amiri للحصول على طباعة عربية حادة وخالية من التقطيع.',
      },
      {
        q: 'هل تُنفَّذ سكريبتات JavaScript خارجية ضارة أثناء التحويل؟',
        a: 'لا، يتم تنقية وتجهيز HTML بأمان داخل المتصفح قبل تصويره إلى PDF لحماية جهازك وبياناتك.',
      },
    ],
    en: [
      {
        q: 'Can I paste HTML snippets or upload an .html file?',
        a: 'Both work—upload a file or paste markup straight into the editor with live preview.',
      },
      {
        q: 'Are CSS colors, tables, and borders preserved?',
        a: 'Yes. Styled tables, headings, and lists paginate cleanly across A4 sheets.',
      },
      {
        q: 'Does it render Arabic RTL HTML cleanly?',
        a: 'Yes, toggle RTL direction and bundled Arabic fonts render crisp connected letters.',
      },
      {
        q: 'Is untrusted HTML sanitized before rendering?',
        a: 'Yes. Scripts and dangerous attributes are stripped locally prior to PDF generation.',
      },
    ],
  },
  ocr: {
    ar: [
      {
        q: 'ما اللغات التي يتعرف عليها محرك OCR المدمج؟',
        a: 'يدعم العربية والإنجليزية والجمع بينهما (ara+eng) للمستندات ثنائية اللغة، بالإضافة إلى لغات عالمية متعددة.',
      },
      {
        q: 'كيف أحصل على أعلى دقة ممكنة عند فحص صورة أو ملزمة ممسوحة؟',
        a: 'استخدم صوراً مستوية ومضاءة جيداً وبدقة واضحة؛ كلما كان التباين بين الخط والخلفية أعلى ارتفعت الدقة بشكل كبير.',
      },
      {
        q: 'لماذا يستغرق تشغيل OCR وقتاً أطول قليلاً من الاستخراج العادي؟',
        a: 'لأن المحرك يحلّل بكسلات كل صفحة بصرياً داخل جهازك دون رفعها لسحابة خارجية، مع عرض نسبة التقدم لكل صفحة.',
      },
      {
        q: 'ماذا يمكنني أن أفعل بالنص بعد استخراجه عبر OCR؟',
        a: 'يمكنك تعديله أو نسخه مباشرةً، أو تنزيله كملف TXT أو تصديره إلى PDF نصي قابل للبحث والنسخ.',
      },
    ],
    en: [
      {
        q: 'Which languages does OCR recognize?',
        a: 'It supports Arabic, English, combined bilingual ara+eng mode, and multiple international languages.',
      },
      {
        q: 'How do I maximize OCR accuracy?',
        a: 'Use crisp, flat, evenly lit scans with strong contrast between text and background.',
      },
      {
        q: 'Why does OCR take a few seconds per page?',
        a: 'Vision recognition runs 100% locally inside your browser without uploading private documents to cloud servers.',
      },
      {
        q: 'What can I export after recognition?',
        a: 'Copy text inline, save UTF-8 TXT, or rebuild a searchable text PDF.',
      },
    ],
  },
  'resume-builder': {
    ar: [
      {
        q: 'هل تتوافق السيرة الذاتية المُصدّرة مع أنظمة فرز المتقدمين (ATS)؟',
        a: 'نعم، تتبع القوالب تسلسلاً واضحاً للعناوين والخبرات والمهارات بدون زخارف تربك قراءة الأنظمة.',
      },
      {
        q: 'هل يمكنني إنشاء سيرة ذاتية عربية وأخرى إنجليزية وتبديل القالب فوراً؟',
        a: 'نعم، بدّل بين RTL وLTR وعدة قوالب وألوان احترافية مع معاينة فورية مطابقة لورقة A4.',
      },
      {
        q: 'هل تُحفظ بياناتي الشخصية التي أكتبها في السيرة الذاتية؟',
        a: 'تبقى بياناتك محلياً في متصفحك فقط ولا تُرسل إلى أي موقع توظيف أو قاعدة بيانات خارجية.',
      },
      {
        q: 'هل أستطيع إضافة صورة شخصية وتصغير حجم PDF الناتج للتقديم؟',
        a: 'نعم، يمكنك إرفاق صورة شخصية اختيارية، وبعد المعاينة يمكنك تمرير الملف لأداة ضغط PDF بنقرة واحدة.',
      },
    ],
    en: [
      {
        q: 'Are the generated CVs ATS-friendly?',
        a: 'Yes. Layouts use clean structured sections for experience, education, and skills that parse smoothly.',
      },
      {
        q: 'Can I switch between Arabic RTL and English LTR?',
        a: 'Yes, toggle direction, accent colors, and templates instantly with live A4 preview.',
      },
      {
        q: 'Is my personal resume data uploaded?',
        a: 'Never. Everything stays privately inside your browser session.',
      },
      {
        q: 'Can I include a profile photo and compress the PDF afterward?',
        a: 'Yes, optional photos fit cleanly and one-click handoff shrinks the PDF for strict job portals.',
      },
    ],
  },
  'id-card-to-pdf': {
    ar: [
      {
        q: 'كيف تجمع الأداة وجهي البطاقة في ورقة واحدة؟',
        a: 'ترفع صورة الوجه الأمامي والوجه الخلفي فتضعهما تلقائياً بمقاس البطاقة الحقيقي المتناسب في منتصف ورقة A4 جاهزة للطباعة.',
      },
      {
        q: 'هل تناسب بطاقات الهوية الوطنية ورخص القيادة والتأمين الصحي؟',
        a: 'نعم، تدعم المقاس القياسي لجميع البطاقات (85.6×54 مم) مع خيار التكبير لسهولة القراءة والطباعة الرسمية.',
      },
      {
        q: 'هل يمكنني تصوير الوجهين مباشرةً بكاميرا الهاتف؟',
        a: 'نعم، اضغط على خانة كل وجه لالتقاط الصورة مباشرةً أو اختيارها من معرض الصور.',
      },
      {
        q: 'هل تُحفظ صور هويتي الشخصية على أي خادم؟',
        a: 'إطلاقاً؛ صور البطاقات تُعالج محلياً بالكامل داخل متصفحك وتُمسح تلقائياً بمجرد إغلاق الصفحة.',
      },
    ],
    en: [
      {
        q: 'How are both sides of the ID arranged on A4?',
        a: 'Upload front and back photos and they are centered cleanly on a single printable A4 sheet at true card scale.',
      },
      {
        q: 'Which cards are supported?',
        a: 'Standard national IDs, driver licenses, residence permits, and insurance cards (with optional enlarged print mode).',
      },
      {
        q: 'Can I snap both sides using my phone camera?',
        a: 'Yes, pick from your gallery or shoot front and back photos straight from your device.',
      },
      {
        q: 'Are my sensitive ID photos uploaded anywhere?',
        a: 'Never. Everything is composed locally in browser memory and vanishes when you close the tab.',
      },
    ],
  },
  'scan-to-pdf': {
    ar: [
      {
        q: 'كيف أحصل على مسح واضح يشبه الماسح الضوئي المكتبي؟',
        a: 'صوّر الورقة في إضاءة متساوية ومن الأعلى مباشرةً، ثم فعّل فلتر «مستند أبيض وأسود/محسّن» لإزالة الظلال وتفتيح الخلفية.',
      },
      {
        q: 'هل يمكنني تصوير عدة صفحات متتالية وتجميعها في ملف PDF واحد؟',
        a: 'نعم، التقط أو أضف أي عدد من الصور، ورتّبها أو أزل أي لقطة غير واضحة قبل التصدير الموحد.',
      },
      {
        q: 'هل تتيح الأداة تدوير الصورة إذا التُقطت بالعرض؟',
        a: 'نعم، يمكنك تدوير كل صفحة بسهولة قبل إنشاء ملف PDF النهائي.',
      },
      {
        q: 'هل أستطيع تحويل الأوراق الممسوحة إلى نص قابل للنسخ لاحقاً؟',
        a: 'نعم، بعد إنشاء الملف مرّره مباشرةً إلى أداة OCR لاستخراج النص العربي أو الإنجليزي منه.',
      },
    ],
    en: [
      {
        q: 'How do I get crisp scanner-like contrast?',
        a: 'Capture straight overhead in even light and apply the clean document enhancement filter to flatten shadows.',
      },
      {
        q: 'Can I scan multiple pages into one PDF packet?',
        a: 'Yes, keep adding photos, reorder or delete blurry shots, and export one unified PDF.',
      },
      {
        q: 'Can sideways camera shots be rotated?',
        a: 'Yes, rotate any individual capture before building the final document.',
      },
      {
        q: 'Can I make scanned pages searchable afterward?',
        a: 'Yes, hand the resulting PDF straight to the OCR tool in one click.',
      },
    ],
  },
  'text-to-pdf': {
    ar: [
      {
        q: 'كيف أستخدم التنسيقات مثل النص العريض والمائل والعناوين بسهولة؟',
        a: 'في «المحرر المرئي» حدّد الكلمة واضغط زر B أو I أو العنوان ليُطبّق التنسيق فوراً أمامك دون رموز، وفي وضع Markdown يمكنك استخدام الرموز القياسية.',
      },
      {
        q: 'ما سمات التنسيق والخطوط المدعومة عند التصدير؟',
        a: 'اختر بين سمات أنيقة (Teal / Classic / Warm) مع دعم كامل لاتجاه RTL والخط العربي الواضح وتقسيم تلقائي للصفحات.',
      },
      {
        q: 'هل يمكنني استيراد ملف نصي أو Markdown جاهز من جهازي؟',
        a: 'نعم، ارفع ملف .txt أو .md وسيُعرض داخل المحرر مع الحفاظ على فواصل الصفحات والعناوين لتعديله قبل التصدير.',
      },
      {
        q: 'هل تظهر الجداول والقوائم النقطية والمربعات بشكل منظم داخل PDF؟',
        a: 'نعم، تُصمَّم الجداول والفقرات والاقتباسات وقوائم المهام بحدود واضحة ومسافات متناسقة تلائم الطباعة على ورق A4.',
      },
    ],
    en: [
      {
        q: 'How do Bold, Italic, and Heading controls work?',
        a: 'In Visual editor mode, select text and tap B, I, or Heading for instant WYSIWYG styling; Markdown mode supports raw syntax too.',
      },
      {
        q: 'Which themes and directions are included?',
        a: 'Pick Teal, Classic, or Warm themes with full Arabic RTL and English LTR pagination onto A4 sheets.',
      },
      {
        q: 'Can I import an existing .txt or .md file?',
        a: 'Yes, import text or Markdown files straight into the editor, polish formatting, and export to PDF.',
      },
      {
        q: 'Are tables, blockquotes, and checklists rendered neatly?',
        a: 'Yes, every element outputs cleanly with balanced borders and print-safe margins.',
      },
    ],
  },
  'pdf-stats': {
    ar: [
      {
        q: 'ما أبرز الإحصاءات التي تستخرجها الأداة من ملف PDF؟',
        a: 'تحسب عدد الصفحات والكلمات والأحرف والفقرات ووقت القراءة والتحدث، توزيع اللغات، مقاسات الأوراق، الصور والخطوط والروابط، وتستخرج الإيميلات والهواتف والتواريخ وبصمة SHA-256.',
      },
      {
        q: 'كيف تعالج الأداة الكلمات العربية المكسّرة أو الناقصة في التقرير؟',
        a: 'تكتشف الأداة تلقائياً الخطوط التالفة وتعيد قراءة الصفحات المتأثرة بصرياً عبر OCR لإخراج كلمات عربية سليمة وإحصاء أدق.',
      },
      {
        q: 'كيف يعمل تبويب «بحث ذكي» داخل الأداة؟',
        a: 'يمكنك كتابة أي كلمة أو عبارة أو رفع صورة (تُقرأ بـ OCR) أو ملف مرجعي (PDF أو Word أو نص) للبحث داخل الملف وإظهار النتائج مفصّلة ومبرزة حسب الصفحة أو الصلة.',
      },
      {
        q: 'ما الصيغ المتاحة لتصدير نتائج التحليل أو البحث؟',
        a: 'يمكنك نسخ الملخص أو التصدير يدوياً عند الطلب بصيغة تقرير PDF متعدد الصفحات، أو TXT، أو CSV، أو JSON.',
      },
    ],
    en: [
      {
        q: 'What metrics does PDF Stats compute?',
        a: 'Page/word/char/paragraph counts, reading and speaking times, script mix, page dimensions, embedded images/fonts/links, entities (emails, URLs, phones, dates), and SHA-256 checksum.',
      },
      {
        q: 'How does it handle broken Arabic font encodings?',
        a: 'It automatically detects garbled Arabic CMap text and repairs affected pages via OCR for accurate words and frequencies.',
      },
      {
        q: 'How does the Smart Search tab work?',
        a: 'Search inside your analyzed PDF by typing text, uploading an image (OCR), or uploading a reference file (.pdf, .docx, .txt, .csv, .md) with instant highlighted results.',
      },
      {
        q: 'Which report formats can I export?',
        a: 'Copy summaries or export on demand as multi-page PDF reports, TXT, CSV, or JSON.',
      },
    ],
  },
  'word-to-pdf': {
    ar: [
      {
        q: 'هل يُحفظ تنسيق العناوين والفقرات والجداول العربية عند التحويل؟',
        a: 'نعم، تُقرأ ملفات DOCX وتُحوَّل بدقة عالية مع دعم كامل للاتجاه العربي RTL والخطوط الواضحة على مقاس A4.',
      },
      {
        q: 'ما إصدارات ملفات Word المدعومة؟',
        a: 'تدعم الأداة ملفات Word الحديثة بصيغة .docx؛ وإذا كان لديك ملف .doc قديم يُنصح بحفظه كـ .docx أولاً.',
      },
      {
        q: 'هل تُضمَّن الصور المدرجة داخل مستند Word؟',
        a: 'نعم، تُستخرج الصور والجداول وتُرتّب تلقائياً داخل الصفحات دون فقدان المحتوى.',
      },
      {
        q: 'هل يُرفع مستند Word السري إلى خوادم Microsoft أو غيرها؟',
        a: 'لا إطلاقاً؛ يتم التحليل والتحويل إلى PDF محلياً بالكامل داخل متصفحك.',
      },
    ],
    en: [
      {
        q: 'Are Arabic headings, paragraphs, and tables preserved?',
        a: 'Yes. DOCX files render cleanly onto A4 sheets with full RTL Arabic typography support.',
      },
      {
        q: 'Which Word extensions work?',
        a: 'Modern .docx files are supported directly. Legacy .doc files should be resaved as .docx first.',
      },
      {
        q: 'Are embedded images included?',
        a: 'Yes, images and tables flow automatically into paginated PDF output.',
      },
      {
        q: 'Is my Word file uploaded to any cloud converter?',
        a: 'Never. Conversion executes strictly inside your browser.',
      },
    ],
  },
  'excel-to-pdf': {
    ar: [
      {
        q: 'هل تتحول الجداول العريضة دون انقطاع الأعمدة خارج الصفحة؟',
        a: 'نعم، يتوفر خيار الاتجاه الأفقي (Landscape) وتصغير الأعمدة تلقائياً لتتسع الجداول المالية الكبيرة في عرض الورقة.',
      },
      {
        q: 'هل يمكنني تحويل ملف CSV أو XLSX يحتوي على عدة أوراق عمل؟',
        a: 'نعم، تدعم الأداة ملفات .xlsx و.xls و.csv مع اختيار الورقة المطلوبة أو تصدير جميع الأوراق في PDF واحد.',
      },
      {
        q: 'هل تُعرض الأسماء والبيانات العربية بالاتجاه الصحيح RTL؟',
        a: 'نعم، تضبط الأداة اتجاه الجدول من اليمين إلى اليسار للبيانات العربية وتحافظ على محاذاة الأرقام بوضوح.',
      },
      {
        q: 'هل تُقرأ القيم المحسوبة من المعادلات أم تظهر المعادلة كنص؟',
        a: 'تظهر النتائج والقيم النهائية المخزّنة في الخلايا ليكون التقرير جاهزاً للطباعة والمشاركة مباشرةً.',
      },
    ],
    en: [
      {
        q: 'How are wide spreadsheets prevented from clipping?',
        a: 'Use Landscape mode and auto-fit scaling so wide columns fit smoothly across each page.',
      },
      {
        q: 'Which spreadsheet formats and sheets are supported?',
        a: 'Upload .xlsx, .xls, or .csv files and choose individual worksheets or export the whole workbook.',
      },
      {
        q: 'Does it preserve Arabic RTL table flow?',
        a: 'Yes, Arabic headers and columns align right-to-left cleanly.',
      },
      {
        q: 'Are formula results displayed cleanly?',
        a: 'Yes, cached calculated cell values render ready for clean printing and distribution.',
      },
    ],
  },
  'powerpoint-to-pdf': {
    ar: [
      {
        q: 'كيف تُحوَّل شرائح العرض التقديمي (.pptx) إلى صفحات PDF؟',
        a: 'تُستخرج النصوص والعناوين والجداول والصور من كل شريحة وتُنسّق على صفحات أفقية منظمة تحافظ على تسلسل العرض.',
      },
      {
        q: 'ما امتدادات العروض التقديمية المدعومة؟',
        a: 'تدعم ملفات PowerPoint الحديثة بصيغة .pptx مباشرةً داخل المتصفح.',
      },
      {
        q: 'هل تدعم الشرائح العربية ذات الاتجاه RTL؟',
        a: 'نعم، تتعرف الأداة على النصوص العربية وتضبط المحاذاة والخطوط لتظهر الشرائح مقروءة وسليمة.',
      },
      {
        q: 'هل أستطيع بعدها وضع 4 شرائح في ورقة واحدة لتوفير الحبر والورق؟',
        a: 'بالتأكيد؛ مرّر ملف PDF الناتج مباشرةً إلى أداة «4 صفحات في ورقة» أو «أبيض وأسود» لتجهيز ملزمة مذاكرة اقتصادية.',
      },
    ],
    en: [
      {
        q: 'How are PowerPoint slides converted to PDF?',
        a: 'Each slide’s headings, bullets, tables, and embedded visuals are extracted into clean landscape PDF pages.',
      },
      {
        q: 'Which presentation formats work?',
        a: 'Modern .pptx files are processed directly inside your browser.',
      },
      {
        q: 'Does it handle Arabic RTL slides?',
        a: 'Yes, Arabic slide copy is aligned right-to-left with clear bundled fonts.',
      },
      {
        q: 'Can I turn converted slides into a 4-up study handout?',
        a: 'Yes, send the output straight to 4 Pages per Sheet or Grayscale PDF in one click.',
      },
    ],
  },
  'pdf-to-powerpoint': {
    ar: [
      {
        q: 'كيف تُبنى الشرائح داخل ملف PowerPoint (.pptx) الناتج؟',
        a: 'تُحوَّل كل صفحة من ملف PDF إلى شريحة مستقلة بأبعاد قياسية 16:9 أو مطابقة لأبعاد الصفحة الأصلية لتسهيل العرض.',
      },
      {
        q: 'هل يمكنني اختيار وضع الصور بدقة عالية أم استخراج النصوص للتعديل؟',
        a: 'يوفر الملف الناتج وضوحاً تاماً للتصميم والشرائح عند العرض، مع دعم استخراج النصوص في ملفات الشرائح النصية.',
      },
      {
        q: 'هل يعمل الملف الناتج على Google Slides وMicrosoft PowerPoint؟',
        a: 'نعم، يتوافق ملف .pptx الناتج مع PowerPoint وKeynote وGoogle Slides على الهاتف والكمبيوتر.',
      },
      {
        q: 'هل يمكنني تحديد نطاق صفحات معين لتحويله إلى شرائح؟',
        a: 'نعم، يمكنك اختيار الصفحات المطلوبة فقط لتقليص حجم العرض التقديمي والتركيز على الشرائح المهمة.',
      },
    ],
    en: [
      {
        q: 'How are PDF pages mapped to PowerPoint slides?',
        a: 'Each page becomes its own slide inside a clean .pptx deck sized to match your aspect ratio.',
      },
      {
        q: 'Does it preserve crisp Arabic design during presentation?',
        a: 'Yes, slide visuals remain pixel-accurate when presented on projectors or screens.',
      },
      {
        q: 'Will it open in Google Slides and Keynote too?',
        a: 'Yes, standard .pptx files work smoothly across PowerPoint, Keynote, and Google Slides.',
      },
      {
        q: 'Can I convert only selected pages into slides?',
        a: 'Yes, filter down to the exact page range you need to keep the deck light and focused.',
      },
    ],
  },
  'pdf-to-pdfa': {
    ar: [
      {
        q: 'ما هو معيار PDF/A ولماذا تطلبه الجهات الحكومية والأرشيفية؟',
        a: 'هو معيار أرشفة دولي (ISO) يضمن أن يفتح الملف بنفس شكله تماماً بعد عشرات السنين دون اعتماد على خطوط أو موارد خارجية.',
      },
      {
        q: 'ما البيانات التي تُضاف أو تُضبط أثناء التحويل إلى PDF/A؟',
        a: 'تُضاف بيانات وصفية قياسية (XMP) ونمط لوني موحّد sRGB مع إزالة العناصر غير المتوافقة مع الأرشفة طويلة الأمد.',
      },
      {
        q: 'هل يبقى النص العربي واضحاً وسليم القراءة داخل ملف PDF/A؟',
        a: 'نعم، يُحفظ المستند بمظهر مطابق تماماً وجاهز للإيداع في أنظمة الأرشفة الرسمية والجامعات.',
      },
      {
        q: 'هل يتغير حجم الملف كثيراً بعد التحويل للأرشفة؟',
        a: 'يظل الحجم قريباً من الأصل غالباً؛ وإذا كنت بحاجة لحجم أصغر للأرشفة، اضغط الملف أولاً ثم حوّله إلى PDF/A.',
      },
    ],
    en: [
      {
        q: 'What is PDF/A and why do archives require it?',
        a: 'PDF/A is an ISO archiving standard ensuring documents render identically decades from now without external dependencies.',
      },
      {
        q: 'What changes during PDF/A preparation?',
        a: 'Standard XMP archival metadata and consistent color profiles are applied while stripping unsupported dynamic references.',
      },
      {
        q: 'Are Arabic fonts and layout preserved?',
        a: 'Yes, documents retain crisp visual fidelity for institutional and university submission.',
      },
      {
        q: 'Does archiving dramatically increase file size?',
        a: 'Usually no—and if you need a compact archive copy, compress first and convert to PDF/A last.',
      },
    ],
  },
  'pdf-to-markdown': {
    ar: [
      {
        q: 'لماذا يفضّل الكتّاب والمطورون تحويل PDF إلى Markdown؟',
        a: 'ينتج ملفاً نصياً خفيفاً ومنظماً بالعناوين والقوائم، مثالياً للنشر في Obsidian وNotion وGitHub ومواقع التوثيق.',
      },
      {
        q: 'هل تتعرف الأداة على العناوين الرئيسية والفرعية والقوائم النقطية؟',
        a: 'نعم، تحلل أحجام الخطوط وتنسيق السطور لتحويل العناوين إلى # و## والقوائم إلى تنسيق Markdown نظيف.',
      },
      {
        q: 'كيف يتصرف التحويل مع الكتب أو المقالات العربية؟',
        a: 'تُطبق معالجة إصلاح ترتيب النص العربي لضمان خروج الفقرات العربية سليمة ومقروءة عند اللصق في Notion أو Obsidian.',
      },
      {
        q: 'هل يمكنني نسخ ناتج Markdown مباشرةً دون تنزيل ملف؟',
        a: 'نعم، يتوفر زر نسخ فوري إلى جانب زر تنزيل ملف .md بترميز UTF-8.',
      },
    ],
    en: [
      {
        q: 'Why convert PDFs to Markdown?',
        a: 'Markdown gives you lightweight structured notes ideal for Obsidian, Notion, GitHub, and documentation wikis.',
      },
      {
        q: 'Are headings and bullet lists detected automatically?',
        a: 'Yes, font sizing and line prefixes map into clean #, ## headings and Markdown list items.',
      },
      {
        q: 'Does it repair Arabic reading order?',
        a: 'Yes, Arabic text normalization keeps paragraphs natural and readable inside modern note apps.',
      },
      {
        q: 'Can I copy Markdown straight to my clipboard?',
        a: 'Yes, copy with one click or download a UTF-8 .md file.',
      },
    ],
  },
};
