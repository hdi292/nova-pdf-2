import { getToolBySlug } from '@/src/lib/toolsRegistry';

export interface ChainedStep {
  slug: string;
  reasonAr: string;
  reasonEn: string;
}

const CHAIN_MAP: Record<string, ChainedStep[]> = {
  'merge-pdf': [
    { slug: 'compress-pdf', reasonAr: 'تصغير الحجم بعد الدمج', reasonEn: 'Shrink merged file' },
    { slug: 'page-numbers', reasonAr: 'توحيد ترقيم الصفحات', reasonEn: 'Number all pages' },
    { slug: 'sign-pdf', reasonAr: 'إضافة توقيعك', reasonEn: 'Sign document' },
    { slug: 'protect-pdf', reasonAr: 'تأمين بكلمة مرور', reasonEn: 'Password protect' },
  ],
  'split-pdf': [
    { slug: 'compress-pdf', reasonAr: 'ضغط الأجزاء', reasonEn: 'Compress output' },
    { slug: 'page-numbers', reasonAr: 'إعادة ترقيم الصفحات', reasonEn: 'Re-number pages' },
    { slug: 'protect-pdf', reasonAr: 'حماية الأجزاء', reasonEn: 'Protect parts' },
  ],
  'extract-pages': [
    { slug: 'compress-pdf', reasonAr: 'ضغط الصفحات المستخرجة', reasonEn: 'Compress pages' },
    { slug: 'sign-pdf', reasonAr: 'توقيع المستخرج', reasonEn: 'Sign extract' },
    { slug: 'protect-pdf', reasonAr: 'تشفير قبل الإرسال', reasonEn: 'Lock before sharing' },
  ],
  'delete-pages': [
    { slug: 'compress-pdf', reasonAr: 'ضغط الملف المنقّح', reasonEn: 'Compress clean PDF' },
    { slug: 'page-numbers', reasonAr: 'تحديث الأرقام', reasonEn: 'Refresh numbering' },
    { slug: 'protect-pdf', reasonAr: 'حماية النسخة النهائية', reasonEn: 'Protect final' },
  ],
  'reorder-pages': [
    { slug: 'page-numbers', reasonAr: 'ترقيم بالترتيب الجديد', reasonEn: 'Number new order' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الحجم', reasonEn: 'Compress size' },
    { slug: 'sign-pdf', reasonAr: 'التوقيع والاعتماد', reasonEn: 'Sign PDF' },
  ],
  'reverse-pdf': [
    { slug: 'page-numbers', reasonAr: 'ترقيم الصفحات', reasonEn: 'Add page numbers' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الملف', reasonEn: 'Compress PDF' },
  ],
  'compress-pdf': [
    { slug: 'sign-pdf', reasonAr: 'توقيع قبل الإرسال', reasonEn: 'Sign before sending' },
    { slug: 'watermark', reasonAr: 'إضافة علامة مائية', reasonEn: 'Add watermark' },
    { slug: 'protect-pdf', reasonAr: 'قفل بكلمة مرور', reasonEn: 'Password lock' },
    { slug: 'pdf-to-pdfa', reasonAr: 'تجهيز للأرشفة PDF/A', reasonEn: 'Archive PDF/A' },
  ],
  'rotate-pdf': [
    { slug: 'crop-pdf', reasonAr: 'قص الهوامش البيضاء', reasonEn: 'Crop white margins' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الملف', reasonEn: 'Compress PDF' },
    { slug: 'merge-pdf', reasonAr: 'دمج مع ملف آخر', reasonEn: 'Merge with another' },
  ],
  'resize-pdf': [
    { slug: 'compress-pdf', reasonAr: 'ضغط الحجم', reasonEn: 'Compress PDF' },
    { slug: 'page-numbers', reasonAr: 'إضافة أرقام الصفحات', reasonEn: 'Add page numbers' },
    { slug: 'grayscale-pdf', reasonAr: 'تجهيز للطباعة الاقتصادية', reasonEn: 'Eco grayscale print' },
  ],
  'crop-pdf': [
    { slug: 'two-up', reasonAr: 'تجميع عدة صفحات في ورقة', reasonEn: 'N-Up print layout' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الحجم', reasonEn: 'Compress PDF' },
    { slug: 'grayscale-pdf', reasonAr: 'تحويل أبيض وأسود', reasonEn: 'Convert to B&W' },
  ],
  'two-up': [
    { slug: 'grayscale-pdf', reasonAr: 'توفير حبر الطباعة', reasonEn: 'Save printer ink' },
    { slug: 'compress-pdf', reasonAr: 'تصغير الحجم', reasonEn: 'Compress file' },
  ],
  'four-up': [
    { slug: 'grayscale-pdf', reasonAr: 'توفير حبر الطباعة', reasonEn: 'Save printer ink' },
    { slug: 'compress-pdf', reasonAr: 'تصغير الحجم', reasonEn: 'Compress file' },
  ],
  'booklet-pdf': [
    { slug: 'grayscale-pdf', reasonAr: 'تحويل أبيض وأسود للطباعة', reasonEn: 'Grayscale for print' },
    { slug: 'compress-pdf', reasonAr: 'تقليل حجم الكتيب', reasonEn: 'Compress booklet' },
  ],
  'grayscale-pdf': [
    { slug: 'compress-pdf', reasonAr: 'تقليص إضافي للحجم', reasonEn: 'Compress further' },
    { slug: 'booklet-pdf', reasonAr: 'تنسيق ككتيّب للطباعة', reasonEn: 'Booklet print' },
  ],
  'word-to-pdf': [
    { slug: 'compress-pdf', reasonAr: 'تقليل الحجم للمشاركة', reasonEn: 'Compress for sharing' },
    { slug: 'sign-pdf', reasonAr: 'توقيع المستند', reasonEn: 'Sign document' },
    { slug: 'watermark', reasonAr: 'إضافة علامة مائية', reasonEn: 'Add watermark' },
    { slug: 'protect-pdf', reasonAr: 'تأمين بكلمة مرور', reasonEn: 'Password protect' },
  ],
  'excel-to-pdf': [
    { slug: 'compress-pdf', reasonAr: 'ضغط الملف', reasonEn: 'Compress PDF' },
    { slug: 'header-footer', reasonAr: 'ترويسة وترقيم الجداول', reasonEn: 'Add header & footer' },
    { slug: 'protect-pdf', reasonAr: 'قفل التقرير المالي', reasonEn: 'Lock financial report' },
  ],
  'powerpoint-to-pdf': [
    { slug: 'four-up', reasonAr: 'طباعة 4 شرائح بالورقة', reasonEn: 'Print 4 slides/sheet' },
    { slug: 'compress-pdf', reasonAr: 'تصغير حجم العرض', reasonEn: 'Compress slides' },
    { slug: 'watermark', reasonAr: 'حماية الشرائح بعلامة', reasonEn: 'Watermark slides' },
  ],
  'images-to-pdf': [
    { slug: 'compress-pdf', reasonAr: 'ضغط الصور داخل PDF', reasonEn: 'Shrink image PDF' },
    { slug: 'ocr', reasonAr: 'استخراج النص القابل للنسخ', reasonEn: 'Run OCR on scans' },
    { slug: 'sign-pdf', reasonAr: 'توقيع المستند', reasonEn: 'Sign document' },
    { slug: 'protect-pdf', reasonAr: 'حماية بكلمة مرور', reasonEn: 'Password protect' },
  ],
  'scan-to-pdf': [
    { slug: 'ocr', reasonAr: 'قراءة النص بالـ OCR', reasonEn: 'Extract text via OCR' },
    { slug: 'compress-pdf', reasonAr: 'تصغير الحجم', reasonEn: 'Compress scan' },
    { slug: 'hide-info', reasonAr: 'طمس البيانات الحساسة', reasonEn: 'Redact sensitive info' },
  ],
  'id-card-to-pdf': [
    { slug: 'watermark', reasonAr: 'كتابة «لغرض التقديم فقط»', reasonEn: 'Add usage watermark' },
    { slug: 'protect-pdf', reasonAr: 'تشفير قبل الإرسال', reasonEn: 'Protect before sharing' },
  ],
  'html-to-pdf': [
    { slug: 'compress-pdf', reasonAr: 'ضغط الملف', reasonEn: 'Compress PDF' },
    { slug: 'page-numbers', reasonAr: 'إضافة أرقام الصفحات', reasonEn: 'Add page numbers' },
  ],
  'resume-builder': [
    { slug: 'compress-pdf', reasonAr: 'ضغط لإيميل التقديم (<1MB)', reasonEn: 'Compress for job email' },
    { slug: 'protect-pdf', reasonAr: 'حماية من التعديل', reasonEn: 'Lock PDF' },
  ],
  'smart-report': [
    { slug: 'sign-pdf', reasonAr: 'اعتماد وتوقيع التقرير', reasonEn: 'Sign report' },
    { slug: 'watermark', reasonAr: 'إضافة علامة سرّي/مسودة', reasonEn: 'Add status watermark' },
    { slug: 'compress-pdf', reasonAr: 'ضغط للمشاركة', reasonEn: 'Compress to share' },
    { slug: 'protect-pdf', reasonAr: 'حماية التقرير', reasonEn: 'Protect report' },
  ],
  'text-to-pdf': [
    { slug: 'header-footer', reasonAr: 'إضافة ترويسة وترقيم', reasonEn: 'Add header & footer' },
    { slug: 'sign-pdf', reasonAr: 'إضافة توقيعك', reasonEn: 'Add signature' },
    { slug: 'compress-pdf', reasonAr: 'تصغير الحجم', reasonEn: 'Compress PDF' },
  ],
  'arabic-fixer': [
    { slug: 'compress-pdf', reasonAr: 'ضغط الحجم', reasonEn: 'Compress PDF' },
    { slug: 'page-numbers', reasonAr: 'ترقيم الصفحات', reasonEn: 'Add page numbers' },
    { slug: 'ai-summarize', reasonAr: 'تلخيص النص المصحّح', reasonEn: 'Summarize fixed doc' },
  ],
  'sign-pdf': [
    { slug: 'flatten-pdf', reasonAr: 'قفل التوقيع ومنع تغييره', reasonEn: 'Flatten & lock signature' },
    { slug: 'protect-pdf', reasonAr: 'تشفير بكلمة مرور', reasonEn: 'Password protect' },
    { slug: 'compress-pdf', reasonAr: 'ضغط للإرسال', reasonEn: 'Compress to share' },
  ],
  'edit-pdf': [
    { slug: 'flatten-pdf', reasonAr: 'دمج وتثبيت التعديلات', reasonEn: 'Flatten edits' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الملف المعدّل', reasonEn: 'Compress edited PDF' },
    { slug: 'protect-pdf', reasonAr: 'تأمين الملف', reasonEn: 'Protect file' },
  ],
  'pdf-forms': [
    { slug: 'flatten-pdf', reasonAr: 'تثبيت الحقول المعبّأة', reasonEn: 'Flatten filled fields' },
    { slug: 'sign-pdf', reasonAr: 'توقيع النموذج', reasonEn: 'Sign form' },
    { slug: 'protect-pdf', reasonAr: 'حماية البيانات', reasonEn: 'Protect data' },
  ],
  'hide-info': [
    { slug: 'flatten-pdf', reasonAr: 'تثبيت الطمس بشكل نهائي', reasonEn: 'Flatten redactions' },
    { slug: 'protect-pdf', reasonAr: 'إقفال بكلمة مرور', reasonEn: 'Lock with password' },
    { slug: 'watermark', reasonAr: 'إضافة علامة مائية', reasonEn: 'Add watermark' },
  ],
  'watermark': [
    { slug: 'flatten-pdf', reasonAr: 'تثبيت العلامة المائية', reasonEn: 'Flatten watermark' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الملف', reasonEn: 'Compress PDF' },
    { slug: 'protect-pdf', reasonAr: 'قفل بكلمة مرور', reasonEn: 'Password lock' },
  ],
  'add-text': [
    { slug: 'sign-pdf', reasonAr: 'إضافة توقيع', reasonEn: 'Add signature' },
    { slug: 'flatten-pdf', reasonAr: 'تثبيت النصوص المضافة', reasonEn: 'Flatten text' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الحجم', reasonEn: 'Compress PDF' },
  ],
  'add-image': [
    { slug: 'flatten-pdf', reasonAr: 'دمج الصورة مع الصفحة', reasonEn: 'Flatten image' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الصور والحجم', reasonEn: 'Compress images' },
  ],
  'add-qr-pdf': [
    { slug: 'sign-pdf', reasonAr: 'توقيع المستند الموثّق', reasonEn: 'Sign verified PDF' },
    { slug: 'protect-pdf', reasonAr: 'حماية الملف', reasonEn: 'Protect PDF' },
  ],
  'comments-pdf': [
    { slug: 'flatten-pdf', reasonAr: 'تثبيت التعليقات للطباعة', reasonEn: 'Flatten comments' },
    { slug: 'compress-pdf', reasonAr: 'ضغط للمراجعة', reasonEn: 'Compress for review' },
  ],
  'flatten-pdf': [
    { slug: 'compress-pdf', reasonAr: 'ضغط النسخة المسطّحة', reasonEn: 'Compress flattened PDF' },
    { slug: 'protect-pdf', reasonAr: 'تأمين بكلمة مرور', reasonEn: 'Password lock' },
    { slug: 'pdf-to-pdfa', reasonAr: 'أرشفة PDF/A', reasonEn: 'Archive PDF/A' },
  ],
  'unlock-pdf': [
    { slug: 'edit-pdf', reasonAr: 'تعديل الملف المفتوح', reasonEn: 'Edit unlocked PDF' },
    { slug: 'merge-pdf', reasonAr: 'دمج مع مستند آخر', reasonEn: 'Merge with another' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الحجم', reasonEn: 'Compress PDF' },
  ],
  'protect-pdf': [
    { slug: 'unlock-pdf', reasonAr: 'اختبار فك التشفير', reasonEn: 'Test unlock' },
  ],
  'repair-pdf': [
    { slug: 'compress-pdf', reasonAr: 'ضغط النسخة المُصلَحة', reasonEn: 'Compress repaired PDF' },
    { slug: 'pdf-to-pdfa', reasonAr: 'تحويل لأرشفة مستقرة', reasonEn: 'Convert to PDF/A' },
  ],
  'ai-summarize': [
    { slug: 'generate-questions', reasonAr: 'توليد أسئلة مراجعة من الملخص', reasonEn: 'Generate quiz questions' },
    { slug: 'translate-pdf', reasonAr: 'ترجمة الملخص', reasonEn: 'Translate summary' },
    { slug: 'compress-pdf', reasonAr: 'ضغط ملف الملخص', reasonEn: 'Compress summary PDF' },
  ],
  'generate-questions': [
    { slug: 'watermark', reasonAr: 'إضافة اسم المدرسة أو المعلم كعلامة مائية', reasonEn: 'Add teacher/school watermark' },
    { slug: 'protect-pdf', reasonAr: 'قفل ورقة الاختبار أو نموذج الإجابة بكلمة مرور', reasonEn: 'Password protect answer key' },
    { slug: 'compress-pdf', reasonAr: 'تصغير حجم ورقة الأسئلة للمشاركة', reasonEn: 'Compress exam PDF' },
  ],
  'translate-pdf': [
    { slug: 'ai-summarize', reasonAr: 'تلخيص النسخة المترجمة', reasonEn: 'Summarize translation' },
    { slug: 'compress-pdf', reasonAr: 'ضغط الحجم', reasonEn: 'Compress PDF' },
    { slug: 'header-footer', reasonAr: 'إضافة ترويسة وترقيم', reasonEn: 'Add header & footer' },
  ],
};

const DEFAULT_CHAIN: ChainedStep[] = [
  { slug: 'compress-pdf', reasonAr: 'ضغط الحجم للمشاركة', reasonEn: 'Compress to share' },
  { slug: 'sign-pdf', reasonAr: 'إضافة توقيع يدوي', reasonEn: 'Add signature' },
  { slug: 'watermark', reasonAr: 'إضافة علامة مائية', reasonEn: 'Add watermark' },
  { slug: 'protect-pdf', reasonAr: 'تأمين بكلمة مرور', reasonEn: 'Password protect' },
];

export function getRecommendedNextTools(toolSlug: string, kind: string): ChainedStep[] {
  if (kind !== 'pdf' && kind !== 'zip') return [];
  const raw = CHAIN_MAP[toolSlug] ?? DEFAULT_CHAIN;
  return raw.filter((item) => item.slug !== toolSlug && Boolean(getToolBySlug(item.slug)));
}
