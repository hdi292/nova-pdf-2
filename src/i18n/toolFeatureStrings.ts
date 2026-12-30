import type { SupportedLang } from './toolsI18n';

export interface ToolFeatureStrings {
  // Organize
  mergeModeLabel: string;
  mergeKeepSizes: string;
  mergeNormalizeA4: string;
  mergeSeparatorBlank: string;
  splitModeLabel: string;
  splitByCount: string;
  splitByRanges: string;
  splitOddEven: string;
  splitRangesPlaceholder: string;
  splitRangesHint: string;
  pageFilterAll: string;
  pageFilterOdd: string;
  pageFilterEven: string;
  pageFilterFirstHalf: string;
  pageFilterSecondHalf: string;
  reorderReverseAll: string;
  reorderRestoreAll: string;
  reorderRemovePage: string;
  reorderActiveCount: string;
  twoUpDivider: string;
  // Edit & Security
  numStartFrom: string;
  numSkipFirst: string;
  numColorLabel: string;
  numTopLeft: string;
  numTopRight: string;
  wmPatternLabel: string;
  wmSingleCenter: string;
  wmTiledGrid: string;
  wmPresetsLabel: string;
  textBgToggle: string;
  textAlignLabel: string;
  alignRight: string;
  alignCenter: string;
  alignLeft: string;
  opacityLabel: string;
  applyScopeLabel: string;
  scopeSinglePage: string;
  scopeAllPages: string;
  scopeLastPage: string;
  metaClearAll: string;
  comparePageLabel: string;
  signIncludeDate: string;
  commentPosX: string;
  commentPosY: string;
  protectCustomWm: string;
  pwdWeak: string;
  pwdFair: string;
  pwdStrong: string;
  redactUndoLast: string;
  redactGray: string;
  // Convert
  pageRangeAll: string;
  pageRangeCustom: string;
  marginNone: string;
  marginSmall: string;
  marginStandard: string;
  imgOrientLabel: string;
  autoFixArabicBtn: string;
  includePageHeaders: string;
  wordFontSizeLabel: string;
  wordPageBreak: string;
  excelSplitSheets: string;
  htmlTemplateLabel: string;
  tplBlank: string;
  tplInvoice: string;
  tplLetter: string;
  idSizeLabel: string;
  idStandard: string;
  idLarge: string;
  idGrayscale: string;
  idBorder: string;
  scanRotate: string;
  scanClearAll: string;
  // Create, AI & Growth
  liveAutoFix: string;
  swapTexts: string;
  dirRtl: string;
  dirLtr: string;
  reportIncludeSig: string;
  aiKeyPointsTitle: string;
  quizScoreLabel: string;
  quizCorrect: string;
  quizWrong: string;
  quizFilterAll: string;
  quizFilterMcq: string;
  quizFilterTf: string;
  quizFilterEssay: string;
  tablesSelectSheet: string;
  tablesMinCols: string;
  grayscaleBwMode: string;
  cropScopeLabel: string;
  mdThemeLabel: string;
  mdSampleBtn: string;
  statsTopPagesTitle: string;
  // Visual PDF Editor, Forms & Flatten
  edToolSelect: string;
  edToolText: string;
  edToolHighlight: string;
  edToolDraw: string;
  edToolRect: string;
  edToolCircle: string;
  edToolLine: string;
  edToolWhiteout: string;
  edToolImage: string;
  edUndo: string;
  edRedo: string;
  edClearPage: string;
  edStrokeWidth: string;
  edFontSize: string;
  edTextPlaceholder: string;
  edClickToPlaceText: string;
  edSavePdf: string;
  edZoomLabel: string;
  formModeFill: string;
  formModeCreate: string;
  formFlattenToggle: string;
  formNoFieldsFound: string;
  formFieldNameLabel: string;
  formFieldTypeText: string;
  formFieldTypeCheck: string;
  formClickPageToAdd: string;
  formFieldsCount: string;
  flattenModeLabel: string;
  flattenFieldsOnly: string;
  flattenFullVisual: string;
  // Office, PDF/A, Markdown
  officeDirectionLabel: string;
  officeAutoDir: string;
  paperSizeLabel: string;
  excelSheetLabel: string;
  excelAllSheets: string;
  orientPortrait: string;
  orientLandscape: string;
  pptModeVisual: string;
  pptModeEditable: string;
  pptAspectLabel: string;
  pdfaStandardLabel: string;
  pdfaStripScripts: string;
  mdIncludePageDividers: string;
  // Translate, OCR Searchable, Header/Footer, Booklet
  trSourceLang: string;
  trTargetLang: string;
  trAutoDetect: string;
  trExportMode: string;
  trModeTranslatedPdf: string;
  trModeBilingualPdf: string;
  trModeTxt: string;
  trTranslateBtn: string;
  trExportPdfBtn: string;
  trInputPlaceholder: string;
  trNetworkFallbackNote: string;
  ocrOutputModeLabel: string;
  ocrModeTxt: string;
  ocrModeSearchablePdf: string;
  hfHeaderSection: string;
  hfFooterSection: string;
  hfRightSlot: string;
  hfCenterSlot: string;
  hfLeftSlot: string;
  hfTokenHint: string;
  hfDividerLine: string;
  bookletBindingLabel: string;
  bookletRtl: string;
  bookletLtr: string;
  bookletFoldLine: string;
  bookletSheetsInfo: string;
}

const EN: ToolFeatureStrings = {
  mergeModeLabel: 'Page sizing & separators',
  mergeKeepSizes: 'Keep original sizes',
  mergeNormalizeA4: 'Normalize all to A4',
  mergeSeparatorBlank: 'Insert blank separator page between files',
  splitModeLabel: 'Split method',
  splitByCount: 'Every N pages',
  splitByRanges: 'Custom ranges',
  splitOddEven: 'Odd / Even pages',
  splitRangesPlaceholder: 'Example: 1-3, 4-8, 9-12',
  splitRangesHint: 'Each range produces a separate PDF file inside the ZIP archive.',
  pageFilterAll: 'All pages',
  pageFilterOdd: 'Odd pages',
  pageFilterEven: 'Even pages',
  pageFilterFirstHalf: 'First half',
  pageFilterSecondHalf: 'Second half',
  reorderReverseAll: 'Reverse order',
  reorderRestoreAll: 'Restore removed',
  reorderRemovePage: 'Exclude page',
  reorderActiveCount: 'Included pages',
  twoUpDivider: 'Draw subtle center divider line',
  numStartFrom: 'Start numbering at',
  numSkipFirst: 'Skip cover page (page 1)',
  numColorLabel: 'Number color',
  numTopLeft: 'Top Left',
  numTopRight: 'Top Right',
  wmPatternLabel: 'Watermark layout',
  wmSingleCenter: 'Single centered stamp',
  wmTiledGrid: 'Tiled across whole page',
  wmPresetsLabel: 'Quick presets',
  textBgToggle: 'Add clean highlight background',
  textAlignLabel: 'Alignment',
  alignRight: 'Right',
  alignCenter: 'Center',
  alignLeft: 'Left',
  opacityLabel: 'Opacity',
  applyScopeLabel: 'Apply to',
  scopeSinglePage: 'Selected page',
  scopeAllPages: 'All pages',
  scopeLastPage: 'Last page only',
  metaClearAll: 'Clear all metadata fields',
  comparePageLabel: 'Visual diff page',
  signIncludeDate: 'Add today’s date under signature',
  commentPosX: 'Horizontal X',
  commentPosY: 'Vertical Y',
  protectCustomWm: 'Protection watermark text',
  pwdWeak: 'Weak password',
  pwdFair: 'Medium strength',
  pwdStrong: 'Strong password',
  redactUndoLast: 'Undo last box',
  redactGray: 'Gray block',
  pageRangeAll: 'All pages',
  pageRangeCustom: 'Page range',
  marginNone: 'No margins',
  marginSmall: 'Small margin',
  marginStandard: 'Standard margin',
  imgOrientLabel: 'Page orientation',
  autoFixArabicBtn: 'Fix Arabic text layout',
  includePageHeaders: 'Include page headers',
  wordFontSizeLabel: 'Font size',
  wordPageBreak: 'Page break between PDF pages',
  excelSplitSheets: 'Separate sheet per PDF page',
  htmlTemplateLabel: 'Starter template',
  tplBlank: 'Simple note',
  tplInvoice: 'Invoice',
  tplLetter: 'Formal letter',
  idSizeLabel: 'Card size on A4',
  idStandard: 'Standard ID (85×54 mm)',
  idLarge: 'Large print (120×76 mm)',
  idGrayscale: 'Photocopy B&W style',
  idBorder: 'Draw card frame',
  scanRotate: 'Rotate 90°',
  scanClearAll: 'Clear all',
  liveAutoFix: 'Live auto-fix as you type',
  swapTexts: 'Use output as input',
  dirRtl: 'RTL (Arabic / Urdu)',
  dirLtr: 'LTR (English / Global)',
  reportIncludeSig: 'Include approval & signature footer',
  aiKeyPointsTitle: 'Key Extracted Highlights',
  quizScoreLabel: 'Score',
  quizCorrect: 'Correct!',
  quizWrong: 'Check answer',
  quizFilterAll: 'All',
  quizFilterMcq: 'MCQ',
  quizFilterTf: 'True / False',
  quizFilterEssay: 'Essay',
  tablesSelectSheet: 'Detected tables preview',
  tablesMinCols: 'Strict table detection (3+ columns)',
  grayscaleBwMode: 'High-contrast pure B&W (maximum ink saving)',
  cropScopeLabel: 'Apply crop to',
  mdThemeLabel: 'Document theme',
  mdSampleBtn: 'Insert sample',
  statsTopPagesTitle: 'Longest Pages by Word Count',
  edToolSelect: 'Select / Move',
  edToolText: 'Text',
  edToolHighlight: 'Highlight',
  edToolDraw: 'Freehand',
  edToolRect: 'Rectangle',
  edToolCircle: 'Circle',
  edToolLine: 'Line',
  edToolWhiteout: 'Whiteout',
  edToolImage: 'Image',
  edUndo: 'Undo',
  edRedo: 'Redo',
  edClearPage: 'Clear page',
  edStrokeWidth: 'Thickness',
  edFontSize: 'Text size',
  edTextPlaceholder: 'Type text to place on page…',
  edClickToPlaceText: 'Click on the page to place this element',
  edSavePdf: 'Apply edits & preview PDF',
  edZoomLabel: 'Zoom',
  formModeFill: 'Fill form fields',
  formModeCreate: 'Add new fields',
  formFlattenToggle: 'Flatten fields (lock data after saving)',
  formNoFieldsFound: 'No interactive AcroForm fields detected in this PDF. Switch to "Add new fields" to place text boxes or checkboxes.',
  formFieldNameLabel: 'Field name',
  formFieldTypeText: 'Text box',
  formFieldTypeCheck: 'Checkbox',
  formClickPageToAdd: 'Click anywhere on the page below to place a new form field',
  formFieldsCount: 'Fields on document',
  flattenModeLabel: 'Flattening method',
  flattenFieldsOnly: 'Flatten form fields & annotations (preserve text)',
  flattenFullVisual: 'Full visual flatten (render immutable pages)',
  officeDirectionLabel: 'Text direction',
  officeAutoDir: 'Auto detect',
  paperSizeLabel: 'Paper size',
  excelSheetLabel: 'Worksheet',
  excelAllSheets: 'All worksheets',
  orientPortrait: 'Portrait',
  orientLandscape: 'Landscape',
  pptModeVisual: 'Visual slide fidelity (1:1 look)',
  pptModeEditable: 'Editable text slides + speaker notes',
  pptAspectLabel: 'Slide ratio',
  pdfaStandardLabel: 'Archival conformance',
  pdfaStripScripts: 'Remove scripts, OpenAction & flatten forms',
  mdIncludePageDividers: 'Include page break headers (--- Page N ---)',
  trSourceLang: 'Source language',
  trTargetLang: 'Target language',
  trAutoDetect: 'Auto-detect',
  trExportMode: 'Export format',
  trModeTranslatedPdf: 'Translated PDF',
  trModeBilingualPdf: 'Bilingual side-by-side PDF',
  trModeTxt: 'Plain text (.txt)',
  trTranslateBtn: 'Translate content',
  trExportPdfBtn: 'Generate & preview PDF',
  trInputPlaceholder: 'Or paste text here to translate without uploading a PDF…',
  trNetworkFallbackNote: 'Translation service is temporarily unavailable; extracted original text is shown below for manual review or export.',
  ocrOutputModeLabel: 'OCR output format',
  ocrModeTxt: 'Editable text (.txt)',
  ocrModeSearchablePdf: 'Searchable PDF (text layer)',
  hfHeaderSection: 'Top Header',
  hfFooterSection: 'Bottom Footer',
  hfRightSlot: 'Right',
  hfCenterSlot: 'Center',
  hfLeftSlot: 'Left',
  hfTokenHint: 'Available variables: {page}, {total}, {date}',
  hfDividerLine: 'Draw subtle separator line',
  bookletBindingLabel: 'Binding direction',
  bookletRtl: 'Right-to-Left (Arabic / Urdu)',
  bookletLtr: 'Left-to-Right (English / Global)',
  bookletFoldLine: 'Draw center fold guide line',
  bookletSheetsInfo: 'Double-sided sheets required (padded to multiple of 4 pages)',
};

const AR: ToolFeatureStrings = {
  mergeModeLabel: 'توحيد المقاس والفواصل',
  mergeKeepSizes: 'إبقاء المقاسات الأصلية',
  mergeNormalizeA4: 'توحيد جميع الصفحات إلى A4',
  mergeSeparatorBlank: 'إضافة صفحة فاصلة بيضاء بين كل ملف وآخر',
  splitModeLabel: 'طريقة التقسيم',
  splitByCount: 'كل عدد محدد من الصفحات',
  splitByRanges: 'نطاقات مخصصة',
  splitOddEven: 'صفحات فردية / زوجية',
  splitRangesPlaceholder: 'مثال: 1-3, 4-8, 9-12',
  splitRangesHint: 'كل نطاق ينتج ملف PDF مستقلاً داخل أرشيف ZIP.',
  pageFilterAll: 'كل الصفحات',
  pageFilterOdd: 'الفردية فقط',
  pageFilterEven: 'الزوجية فقط',
  pageFilterFirstHalf: 'النصف الأول',
  pageFilterSecondHalf: 'النصف الثاني',
  reorderReverseAll: 'عكس الكل',
  reorderRestoreAll: 'استعادة المحذوفة',
  reorderRemovePage: 'استبعاد الصفحة',
  reorderActiveCount: 'الصفحات المضمّنة',
  twoUpDivider: 'رسم خط فاصل خفيف بين الصفحتين',
  numStartFrom: 'بدء العد من رقم',
  numSkipFirst: 'تخطي صفحة الغلاف (الصفحة 1)',
  numColorLabel: 'لون الترقيم',
  numTopLeft: 'أعلى اليسار',
  numTopRight: 'أعلى اليمين',
  wmPatternLabel: 'نمط التوزيع',
  wmSingleCenter: 'علامة واحدة بالمنتصف',
  wmTiledGrid: 'تكرار العلامة على كامل الصفحة',
  wmPresetsLabel: 'قوالب سريعة',
  textBgToggle: 'إضافة خلفية إبراز للنص',
  textAlignLabel: 'المحاذاة',
  alignRight: 'يمين',
  alignCenter: 'وسط',
  alignLeft: 'يسار',
  opacityLabel: 'الشفافية',
  applyScopeLabel: 'نطاق التطبيق',
  scopeSinglePage: 'الصفحة المحددة',
  scopeAllPages: 'جميع الصفحات',
  scopeLastPage: 'الصفحة الأخيرة فقط',
  metaClearAll: 'مسح جميع الحقول للتنظيف',
  comparePageLabel: 'صفحة المقارنة البصرية',
  signIncludeDate: 'إدراج تاريخ اليوم أسفل التوقيع',
  commentPosX: 'الموضع الأفقي',
  commentPosY: 'الموضع العمودي',
  protectCustomWm: 'نص العلامة المائية للحماية',
  pwdWeak: 'كلمة مرور ضعيفة',
  pwdFair: 'متوسطة القوة',
  pwdStrong: 'كلمة مرور قوية',
  redactUndoLast: 'تراجع عن آخر تحديد',
  redactGray: 'طمس رمادي',
  pageRangeAll: 'جميع الصفحات',
  pageRangeCustom: 'نطاق صفحات محدد',
  marginNone: 'بدون هوامش',
  marginSmall: 'هامش صغير',
  marginStandard: 'هامش قياسي',
  imgOrientLabel: 'اتجاه الصفحة',
  autoFixArabicBtn: 'إصلاح ترتيب النص العربي',
  includePageHeaders: 'تضمين فواصل أرقام الصفحات',
  wordFontSizeLabel: 'حجم الخط',
  wordPageBreak: 'فاصل صفحة بين كل صفحة PDF',
  excelSplitSheets: 'ورقة مستقلة لكل صفحة PDF',
  htmlTemplateLabel: 'قالب جاهز',
  tplBlank: 'مستند بسيط',
  tplInvoice: 'فاتورة',
  tplLetter: 'خطاب رسمي',
  idSizeLabel: 'مقاس البطاقة في A4',
  idStandard: 'حجم قياسي (85×54 مم)',
  idLarge: 'حجم كبير واضح (120×76 مم)',
  idGrayscale: 'نمط تصوير أبيض وأسود',
  idBorder: 'رسم إطار خفيف للبطاقة',
  scanRotate: 'تدوير 90°',
  scanClearAll: 'مسح الكل',
  liveAutoFix: 'تصحيح فوري أثناء الكتابة',
  swapTexts: 'نقل النتيجة لحقل الإدخال',
  dirRtl: 'من اليمين لليسار (عربي / أردو)',
  dirLtr: 'من اليسار لليمين (إنجليزي)',
  reportIncludeSig: 'إضافة تذييل الاعتماد والتوقيع',
  aiKeyPointsTitle: 'أبرز النقاط المستخلصة',
  quizScoreLabel: 'النتيجة',
  quizCorrect: 'إجابة صحيحة!',
  quizWrong: 'تحقق من الإجابة',
  quizFilterAll: 'الكل',
  quizFilterMcq: 'اختيار من متعدد',
  quizFilterTf: 'صح أم خطأ',
  quizFilterEssay: 'مقالي',
  tablesSelectSheet: 'معاينة الجداول المكتشفة',
  tablesMinCols: 'اكتشاف صارم للجداول (3 أعمدة فأكثر)',
  grayscaleBwMode: 'أبيض وأسود حاد (أقصى توفير لحبر الطباعة)',
  cropScopeLabel: 'تطبيق القص على',
  mdThemeLabel: 'سمة التنسيق',
  mdSampleBtn: 'إدراج نموذج',
  statsTopPagesTitle: 'أطول الصفحات حسب عدد الكلمات',
  edToolSelect: 'تحديد / نقل',
  edToolText: 'إضافة نص',
  edToolHighlight: 'تمييز',
  edToolDraw: 'قلم حر',
  edToolRect: 'مستطيل',
  edToolCircle: 'دائرة',
  edToolLine: 'خط مستقيم',
  edToolWhiteout: 'طمس أبيض',
  edToolImage: 'صورة / ختم',
  edUndo: 'تراجع',
  edRedo: 'إعادة',
  edClearPage: 'مسح الصفحة',
  edStrokeWidth: 'السُمك',
  edFontSize: 'حجم النص',
  edTextPlaceholder: 'اكتب النص المراد إضافته على الصفحة…',
  edClickToPlaceText: 'انقر على موضع في الصفحة لوضع العنصر',
  edSavePdf: 'حفظ التعديلات ومعاينة PDF',
  edZoomLabel: 'التكبير',
  formModeFill: 'تعبئة النموذج الحالي',
  formModeCreate: 'إضافة حقول جديدة',
  formFlattenToggle: 'تسطيح الحقول (قفل البيانات بعد الحفظ)',
  formNoFieldsFound: 'لا توجد حقول نماذج تفاعلية في هذا الملف. انتقل إلى «إضافة حقول جديدة» لوضع حقول نصوص أو مربعات اختيار.',
  formFieldNameLabel: 'اسم الحقل',
  formFieldTypeText: 'حقل نص',
  formFieldTypeCheck: 'مربع اختيار',
  formClickPageToAdd: 'انقر في أي مكان على الصفحة لإضافة حقل نموذج جديد',
  formFieldsCount: 'عدد الحقول',
  flattenModeLabel: 'أسلوب التسطيح',
  flattenFieldsOnly: 'تسطيح حقول النماذج فقط (الحفاظ على النصوص متجهية)',
  flattenFullVisual: 'تسطيح بصري كامل (صفحات ثابتة غير قابلة للتعديل)',
  officeDirectionLabel: 'اتجاه المستند',
  officeAutoDir: 'تلقائي حسب المحتوى',
  paperSizeLabel: 'مقاس الورق',
  excelSheetLabel: 'ورقة العمل',
  excelAllSheets: 'جميع الأوراق',
  orientPortrait: 'عمودي (Portrait)',
  orientLandscape: 'أفقي (Landscape)',
  pptModeVisual: 'تصميم مطابق 1:1 (شرائح عالية الدقة)',
  pptModeEditable: 'نصوص قابلة للتحرير + ملاحظات المتحدث',
  pptAspectLabel: 'أبعاد الشرائح',
  pdfaStandardLabel: 'معيار الأرشفة',
  pdfaStripScripts: 'إزالة السكربتات وتسطيح النماذج لضمان التوافق',
  mdIncludePageDividers: 'تضمين فواصل أرقام الصفحات (--- صفحة N ---)',
  trSourceLang: 'لغة المصدر',
  trTargetLang: 'اللغة الهدف',
  trAutoDetect: 'كشف تلقائي',
  trExportMode: 'صيغة التصدير',
  trModeTranslatedPdf: 'ملف PDF مترجم',
  trModeBilingualPdf: 'ملف ثنائي اللغة (الأصل + الترجمة)',
  trModeTxt: 'ملف نصي (.txt)',
  trTranslateBtn: 'بدء الترجمة',
  trExportPdfBtn: 'إنشاء ومعاينة PDF المترجم',
  trInputPlaceholder: 'أو الصق النص هنا مباشرة للترجمة بدون رفع ملف…',
  trNetworkFallbackNote: 'تعذر الوصول لخدمة الترجمة الآلية حالياً؛ تم عرض النص المستخرج لتعديله أو تصديره يدوياً.',
  ocrOutputModeLabel: 'صيغة مخرجات OCR',
  ocrModeTxt: 'نص قابل للتعديل (.txt)',
  ocrModeSearchablePdf: 'PDF قابل للبحث (طبقة نصية مدمجة)',
  hfHeaderSection: 'الرأس العلوي (Header)',
  hfFooterSection: 'التذييل السفلي (Footer)',
  hfRightSlot: 'يمين',
  hfCenterSlot: 'وسط',
  hfLeftSlot: 'يسار',
  hfTokenHint: 'المتغيرات المتاحة: {page} رقم الصفحة، {total} الإجمالي، {date} التاريخ',
  hfDividerLine: 'رسم خط فاصل أنيق',
  bookletBindingLabel: 'اتجاه تجليد الكتيّب',
  bookletRtl: 'من اليمين لليسار (عربي / أردو)',
  bookletLtr: 'من اليسار لليمين (إنجليزي / عالمي)',
  bookletFoldLine: 'رسم خط طي المنتصف الإرشادي',
  bookletSheetsInfo: 'عدد الأوراق المزدوجة المطلوبة للطباعة (يُكمل لمضاعفات 4)',
};

const ZH: ToolFeatureStrings = {
  ...EN,
  mergeModeLabel: '页面尺寸与分隔',
  mergeKeepSizes: '保留原始尺寸',
  mergeNormalizeA4: '全部统一为 A4',
  mergeSeparatorBlank: '在文件之间插入空白分隔页',
  splitModeLabel: '拆分方式',
  splitByCount: '按固定页数',
  splitByRanges: '自定义页码范围',
  splitOddEven: '奇偶页拆分',
  pageFilterAll: '全部页面',
  pageFilterOdd: '仅奇数页',
  pageFilterEven: '仅偶数页',
  pageFilterFirstHalf: '前半部分',
  pageFilterSecondHalf: '后半部分',
  reorderReverseAll: '全部倒序',
  reorderRestoreAll: '恢复已排除',
  reorderRemovePage: '排除此页',
  reorderActiveCount: '保留页数',
  twoUpDivider: '在两页之间绘制细分隔线',
  numStartFrom: '起始页码',
  numSkipFirst: '跳过封面（第1页）',
  numColorLabel: '页码颜色',
  numTopLeft: '左上角',
  numTopRight: '右上角',
  wmPatternLabel: '水印布局',
  wmSingleCenter: '居中单个',
  wmTiledGrid: '整页平铺',
  wmPresetsLabel: '快捷预设',
  textBgToggle: '添加文本高亮背景',
  opacityLabel: '不透明度',
  applyScopeLabel: '应用范围',
  scopeSinglePage: '选定页面',
  scopeAllPages: '所有页面',
  scopeLastPage: '仅最后一页',
  metaClearAll: '清空所有元数据',
  comparePageLabel: '可视化对比页码',
  signIncludeDate: '在签名下方添加今日日期',
  pwdWeak: '弱密码',
  pwdFair: '中等强度',
  pwdStrong: '强密码',
  redactUndoLast: '撤销上一个框',
  redactGray: '灰色遮挡',
  pageRangeAll: '全部页面',
  pageRangeCustom: '指定页码',
  marginNone: '无边距',
  marginSmall: '窄边距',
  marginStandard: '标准边距',
  includePageHeaders: '包含页码分隔标题',
  excelSplitSheets: '每页单独生成工作表',
  htmlTemplateLabel: '内置模板',
  tplBlank: '简洁文档',
  tplInvoice: '发票模板',
  tplLetter: '正式信函',
  idSizeLabel: 'A4 上的证件尺寸',
  idGrayscale: '黑白复印风格',
  idBorder: '绘制边框',
  scanClearAll: '清空全部',
  liveAutoFix: '输入时实时修复',
  dirRtl: '从右到左 (RTL)',
  dirLtr: '从左到右 (LTR)',
  reportIncludeSig: '添加审批签名页脚',
  aiKeyPointsTitle: '核心要点提取',
  quizScoreLabel: '得分',
  quizCorrect: '正确！',
  quizWrong: '查看答案',
  quizFilterAll: '全部',
  quizFilterMcq: '选择题',
  quizFilterTf: '判断题',
  quizFilterEssay: '简答题',
  tablesSelectSheet: '检测到的表格预览',
  grayscaleBwMode: '高对比纯黑白（极致省墨）',
  cropScopeLabel: '裁剪应用范围',
  mdSampleBtn: '插入示例',
  statsTopPagesTitle: '字数最多的页面',
  edToolSelect: '选择 / 移动',
  edToolText: '文字',
  edToolHighlight: '高亮',
  edToolDraw: '画笔',
  edToolRect: '矩形',
  edToolCircle: '圆形',
  edToolLine: '直线',
  edToolWhiteout: '遮白',
  edToolImage: '图片',
  edUndo: '撤销',
  edRedo: '重做',
  edClearPage: '清空本页',
  edSavePdf: '应用编辑并预览 PDF',
  formModeFill: '填写表单',
  formModeCreate: '添加表单域',
  formFlattenToggle: '拼合表单（保存后锁定）',
  flattenFullVisual: '完全视觉拼合（不可编辑）',
  trTranslateBtn: '开始翻译',
  trExportPdfBtn: '生成并预览 PDF',
  ocrOutputModeLabel: 'OCR 输出格式',
  ocrModeTxt: '可编辑文本 (.txt)',
  ocrModeSearchablePdf: '可搜索 PDF（含文本层）',
  hfHeaderSection: '页眉',
  hfFooterSection: '页脚',
  bookletBindingLabel: '装订方向',
};

const HI: ToolFeatureStrings = {
  ...EN,
  mergeModeLabel: 'पेज आकार और विभाजक',
  mergeKeepSizes: 'मूल आकार रखें',
  mergeNormalizeA4: 'सभी को A4 में बदलें',
  mergeSeparatorBlank: 'फ़ाइलों के बीच खाली पेज जोड़ें',
  splitModeLabel: 'विभाजन तरीका',
  splitByCount: 'हर N पेज',
  splitByRanges: 'कस्टम रेंज',
  splitOddEven: 'विषम / सम पेज',
  pageFilterAll: 'सभी पेज',
  pageFilterOdd: 'विषम पेज',
  pageFilterEven: 'सम पेज',
  reorderReverseAll: 'क्रम उलटें',
  reorderRestoreAll: 'हटाए गए वापस लाएँ',
  numSkipFirst: 'पहला पेज छोड़ें',
  wmPatternLabel: 'वॉटरमार्क लेआउट',
  wmSingleCenter: 'केंद्र में एक',
  wmTiledGrid: 'पूरे पेज पर ग्रिड',
  opacityLabel: 'अपारदर्शिता',
  scopeSinglePage: 'चयनित पेज',
  scopeAllPages: 'सभी पेज',
  scopeLastPage: 'केवल अंतिम पेज',
  metaClearAll: 'सभी मेटाडेटा साफ़ करें',
  signIncludeDate: 'हस्ताक्षर के नीचे आज की तारीख़ जोड़ें',
  redactUndoLast: 'अंतिम बॉक्स हटाएँ',
  aiKeyPointsTitle: 'मुख्य बिंदु',
  quizScoreLabel: 'स्कोर',
  grayscaleBwMode: 'शुद्ध ब्लैक एंड व्हाइट (अधिकतम स्याही बचत)',
  statsTopPagesTitle: 'शब्दों के अनुसार सबसे बड़े पेज',
  edToolText: 'टेक्स्ट',
  edToolHighlight: 'हाईलाइट',
  edToolDraw: 'ड्रॉ',
  edSavePdf: 'बदलाव सहेजें और पूर्वावलोकन करें',
  formModeFill: 'फ़ॉर्म भरें',
  formModeCreate: 'नए फ़ील्ड जोड़ें',
  trTranslateBtn: 'अनुवाद करें',
  trExportPdfBtn: 'PDF तैयार करें',
  ocrOutputModeLabel: 'OCR आउटपुट',
  ocrModeSearchablePdf: 'खोजने योग्य PDF',
};

const ES: ToolFeatureStrings = {
  ...EN,
  mergeModeLabel: 'Tamaño y separadores',
  mergeKeepSizes: 'Mantener tamaños originales',
  mergeNormalizeA4: 'Unificar todo a A4',
  mergeSeparatorBlank: 'Insertar página en blanco entre archivos',
  splitModeLabel: 'Método de división',
  splitByCount: 'Cada N páginas',
  splitByRanges: 'Rangos personalizados',
  splitOddEven: 'Páginas impares / pares',
  pageFilterAll: 'Todas las páginas',
  pageFilterOdd: 'Páginas impares',
  pageFilterEven: 'Páginas pares',
  reorderReverseAll: 'Invertir orden',
  reorderRestoreAll: 'Restaurar excluidas',
  numStartFrom: 'Empezar numeración en',
  numSkipFirst: 'Omitir portada (pág. 1)',
  wmPatternLabel: 'Diseño de marca',
  wmSingleCenter: 'Centrada única',
  wmTiledGrid: 'Repetida en mosaico',
  opacityLabel: 'Opacidad',
  scopeSinglePage: 'Página actual',
  scopeAllPages: 'Todas las páginas',
  scopeLastPage: 'Solo última página',
  metaClearAll: 'Limpiar todos los metadatos',
  signIncludeDate: 'Añadir fecha de hoy bajo la firma',
  redactUndoLast: 'Deshacer último cuadro',
  aiKeyPointsTitle: 'Puntos clave extraídos',
  quizScoreLabel: 'Puntuación',
  quizCorrect: '¡Correcto!',
  quizWrong: 'Ver respuesta',
  grayscaleBwMode: 'Blanco y negro puro (máximo ahorro de tinta)',
  statsTopPagesTitle: 'Páginas con más palabras',
  edToolSelect: 'Seleccionar',
  edToolText: 'Texto',
  edToolHighlight: 'Resaltar',
  edToolDraw: 'Dibujo libre',
  edToolWhiteout: 'Corrector blanco',
  edUndo: 'Deshacer',
  edRedo: 'Rehacer',
  edSavePdf: 'Aplicar cambios y previsualizar PDF',
  formModeFill: 'Rellenar formulario',
  formModeCreate: 'Añadir campos',
  formFlattenToggle: 'Aplanar campos (bloquear edición)',
  trTranslateBtn: 'Traducir contenido',
  trExportPdfBtn: 'Generar y previsualizar PDF',
  ocrOutputModeLabel: 'Formato OCR',
  ocrModeSearchablePdf: 'PDF con texto buscable',
  hfHeaderSection: 'Encabezado',
  hfFooterSection: 'Pie de página',
};

const FR: ToolFeatureStrings = {
  ...EN,
  mergeModeLabel: 'Format et séparateurs',
  mergeKeepSizes: 'Conserver les tailles d’origine',
  mergeNormalizeA4: 'Normaliser tout en A4',
  mergeSeparatorBlank: 'Insérer une page blanche entre les fichiers',
  splitModeLabel: 'Mode de division',
  splitByCount: 'Toutes les N pages',
  splitByRanges: 'Plages personnalisées',
  splitOddEven: 'Pages impaires / paires',
  pageFilterAll: 'Toutes les pages',
  pageFilterOdd: 'Pages impaires',
  pageFilterEven: 'Pages paires',
  reorderReverseAll: 'Inverser l’ordre',
  reorderRestoreAll: 'Restaurer tout',
  numStartFrom: 'Commencer au numéro',
  numSkipFirst: 'Ignorer la couverture (p. 1)',
  wmPatternLabel: 'Disposition',
  wmSingleCenter: 'Centré unique',
  wmTiledGrid: 'Mosaïque sur la page',
  opacityLabel: 'Opacité',
  scopeSinglePage: 'Page sélectionnée',
  scopeAllPages: 'Toutes les pages',
  scopeLastPage: 'Dernière page uniquement',
  metaClearAll: 'Effacer toutes les métadonnées',
  signIncludeDate: 'Ajouter la date sous la signature',
  redactUndoLast: 'Annuler le dernier cadre',
  aiKeyPointsTitle: 'Points clés extraits',
  quizScoreLabel: 'Score',
  quizCorrect: 'Correct !',
  quizWrong: 'Voir la réponse',
  grayscaleBwMode: 'Noir et blanc pur (économie d’encre max)',
  statsTopPagesTitle: 'Pages les plus longues',
  edToolSelect: 'Sélectionner',
  edToolText: 'Texte',
  edToolHighlight: 'Surligner',
  edToolDraw: 'Dessin libre',
  edToolWhiteout: 'Masquage blanc',
  edUndo: 'Annuler',
  edRedo: 'Rétablir',
  edSavePdf: 'Appliquer et aperçu PDF',
  formModeFill: 'Remplir le formulaire',
  formModeCreate: 'Ajouter des champs',
  formFlattenToggle: 'Aplatir les champs',
  trTranslateBtn: 'Traduire',
  trExportPdfBtn: 'Générer et aperçu PDF',
  ocrOutputModeLabel: 'Format OCR',
  ocrModeSearchablePdf: 'PDF interrogeable',
  hfHeaderSection: 'En-tête',
  hfFooterSection: 'Pied de page',
};

const BN: ToolFeatureStrings = {
  ...EN,
  mergeModeLabel: 'পৃষ্ঠার আকার ও বিভাজক',
  mergeKeepSizes: 'মূল আকার রাখুন',
  mergeNormalizeA4: 'সব A4-এ রূপান্তর করুন',
  splitModeLabel: 'বিভাজনের ধরন',
  splitByCount: 'প্রতি N পাতা',
  splitByRanges: 'কাস্টম রেঞ্জ',
  splitOddEven: 'বিজোড় / জোড় পাতা',
  reorderReverseAll: 'ক্রম উল্টান',
  scopeSinglePage: 'নির্বাচিত পাতা',
  scopeAllPages: 'সব পাতা',
  scopeLastPage: 'শুধু শেষ পাতা',
  redactUndoLast: 'শেষ বক্স বাদ দিন',
  aiKeyPointsTitle: 'মূল পয়েন্টসমূহ',
  quizScoreLabel: 'স্কোর',
  grayscaleBwMode: 'খাঁটি সাদা-কালো (সর্বোচ্চ কালি সাশ্রয়)',
  statsTopPagesTitle: 'শব্দ সংখ্যায় সবচেয়ে বড় পাতা',
  edToolText: 'টেক্সট',
  edToolDraw: 'আঁকুন',
  edSavePdf: 'সংরক্ষণ ও প্রিভিউ PDF',
  trTranslateBtn: 'অনুবাদ করুন',
  ocrModeSearchablePdf: 'সার্চযোগ্য PDF',
};

const PT: ToolFeatureStrings = {
  ...EN,
  mergeModeLabel: 'Tamanho e separadores',
  mergeKeepSizes: 'Manter tamanhos originais',
  mergeNormalizeA4: 'Padronizar tudo em A4',
  mergeSeparatorBlank: 'Inserir página em branco entre arquivos',
  splitModeLabel: 'Método de divisão',
  splitByCount: 'A cada N páginas',
  splitByRanges: 'Intervalos personalizados',
  splitOddEven: 'Ímpares / Pares',
  pageFilterAll: 'Todas as páginas',
  pageFilterOdd: 'Ímpares',
  pageFilterEven: 'Pares',
  reorderReverseAll: 'Inverter ordem',
  reorderRestoreAll: 'Restaurar excluídas',
  numSkipFirst: 'Pular capa (pág. 1)',
  wmPatternLabel: 'Distribuição',
  wmSingleCenter: 'Centralizada',
  wmTiledGrid: 'Repetida em grade',
  opacityLabel: 'Opacidade',
  scopeSinglePage: 'Página atual',
  scopeAllPages: 'Todas as páginas',
  scopeLastPage: 'Apenas última página',
  metaClearAll: 'Limpar todos os metadados',
  signIncludeDate: 'Incluir data de hoje abaixo da assinatura',
  redactUndoLast: 'Desfazer último quadro',
  aiKeyPointsTitle: 'Pontos principais extraídos',
  quizScoreLabel: 'Pontuação',
  grayscaleBwMode: 'Preto e branco puro (economia máxima de tinta)',
  statsTopPagesTitle: 'Páginas com mais palavras',
  edToolSelect: 'Selecionar',
  edToolText: 'Texto',
  edToolHighlight: 'Realçar',
  edToolDraw: 'Desenho livre',
  edUndo: 'Desfazer',
  edRedo: 'Refazer',
  edSavePdf: 'Aplicar edições e visualizar PDF',
  formModeFill: 'Preencher formulário',
  formModeCreate: 'Adicionar campos',
  trTranslateBtn: 'Traduzir conteúdo',
  trExportPdfBtn: 'Gerar e visualizar PDF',
  ocrOutputModeLabel: 'Formato OCR',
  ocrModeSearchablePdf: 'PDF pesquisável',
  hfHeaderSection: 'Cabeçalho',
  hfFooterSection: 'Rodapé',
};

const RU: ToolFeatureStrings = {
  ...EN,
  mergeModeLabel: 'Размер страниц и разделители',
  mergeKeepSizes: 'Сохранить исходные размеры',
  mergeNormalizeA4: 'Привести всё к формату A4',
  mergeSeparatorBlank: 'Добавить пустой лист между файлами',
  splitModeLabel: 'Способ разделения',
  splitByCount: 'По N страниц',
  splitByRanges: 'Свои диапазоны',
  splitOddEven: 'Чётные / Нечётные',
  pageFilterAll: 'Все страницы',
  pageFilterOdd: 'Нечётные',
  pageFilterEven: 'Чётные',
  reorderReverseAll: 'Перевернуть порядок',
  reorderRestoreAll: 'Восстановить удалённые',
  numStartFrom: 'Начать с номера',
  numSkipFirst: 'Пропустить 1-ю стр.',
  wmPatternLabel: 'Расположение',
  wmSingleCenter: 'Один по центру',
  wmTiledGrid: 'Замостить весь лист',
  opacityLabel: 'Прозрачность',
  scopeSinglePage: 'Выбранная стр.',
  scopeAllPages: 'Все страницы',
  scopeLastPage: 'Только последняя',
  metaClearAll: 'Очистить все метаданные',
  signIncludeDate: 'Добавить дату под подписью',
  redactUndoLast: 'Отменить последний блок',
  aiKeyPointsTitle: 'Ключевые тезисы',
  quizScoreLabel: 'Счёт',
  quizCorrect: 'Верно!',
  quizWrong: 'См. ответ',
  grayscaleBwMode: 'Чистый ч/б (макс. экономия тонера)',
  statsTopPagesTitle: 'Самые объёмные страницы',
  edToolSelect: 'Выбрать',
  edToolText: 'Текст',
  edToolHighlight: 'Маркер',
  edToolDraw: 'Карандаш',
  edUndo: 'Отменить',
  edRedo: 'Повторить',
  edSavePdf: 'Применить и предпросмотр PDF',
  formModeFill: 'Заполнить форму',
  formModeCreate: 'Добавить поля',
  trTranslateBtn: 'Перевести',
  trExportPdfBtn: 'Создать PDF',
  ocrOutputModeLabel: 'Формат OCR',
  ocrModeSearchablePdf: 'PDF с текстовым слоем',
  hfHeaderSection: 'Верхний колонтитул',
  hfFooterSection: 'Нижний колонтитул',
};

const UR: ToolFeatureStrings = {
  ...EN,
  mergeModeLabel: 'صفحے کا سائز اور فاصلے',
  mergeKeepSizes: 'اصل سائز برقرار رکھیں',
  mergeNormalizeA4: 'سب صفحات کو A4 میں یکساں کریں',
  mergeSeparatorBlank: 'فائلوں کے درمیان خالی صفحہ شامل کریں',
  splitModeLabel: 'تقسیم کا طریقہ',
  splitByCount: 'ہر N صفحات',
  splitByRanges: 'مخصوص رینج',
  splitOddEven: 'طاق / جفت صفحات',
  pageFilterAll: 'تمام صفحات',
  pageFilterOdd: 'صرف طاق',
  pageFilterEven: 'صرف جفت',
  reorderReverseAll: 'ترتیب الٹیں',
  reorderRestoreAll: 'حذف شدہ بحال کریں',
  numStartFrom: 'شمار شروع کریں',
  numSkipFirst: 'پہلا صفحہ چھوڑیں',
  wmPatternLabel: 'واٹر مارک انداز',
  wmSingleCenter: 'درمیان میں ایک',
  wmTiledGrid: 'پورے صفحے پر',
  opacityLabel: 'شفافیت',
  scopeSinglePage: 'منتخب صفحہ',
  scopeAllPages: 'تمام صفحات',
  scopeLastPage: 'صرف آخری صفحہ',
  metaClearAll: 'تمام میٹاڈیٹا صاف کریں',
  signIncludeDate: 'دستخط کے نیچے آج کی تاریخ لکھیں',
  redactUndoLast: 'آخری باکس واپس لیں',
  aiKeyPointsTitle: 'اہم نکات',
  quizScoreLabel: 'اسکور',
  quizCorrect: 'درست!',
  quizWrong: 'جواب دیکھیں',
  grayscaleBwMode: 'خالص سیاہ و سفید (زیادہ سے زیادہ سیاہی کی بچت)',
  statsTopPagesTitle: 'الفاظ کے لحاظ سے بڑے صفحات',
  edToolSelect: 'منتخب کریں',
  edToolText: 'ٹیکسٹ',
  edToolHighlight: 'ہائی لائٹ',
  edToolDraw: 'فری ہینڈ',
  edUndo: 'واپس لیں',
  edRedo: 'دوبارہ کریں',
  edSavePdf: 'تبدیلیاں محفوظ اور PDF دیکھیں',
  formModeFill: 'فارم پُر کریں',
  formModeCreate: 'نئے خانے شامل کریں',
  trTranslateBtn: 'ترجمہ شروع کریں',
  trExportPdfBtn: 'ترجمہ شدہ PDF بنائیں',
  ocrOutputModeLabel: 'OCR آؤٹ پٹ',
  ocrModeSearchablePdf: 'قابلِ تلاش PDF',
  hfHeaderSection: 'ہیڈر',
  hfFooterSection: 'فوٹر',
  bookletBindingLabel: 'بائنڈنگ کی سمت',
};

export const TOOL_FEATURE_STRINGS: Record<SupportedLang, ToolFeatureStrings> = {
  ar: AR,
  en: EN,
  zh: ZH,
  hi: HI,
  es: ES,
  fr: FR,
  bn: BN,
  pt: PT,
  ru: RU,
  ur: UR,
};
