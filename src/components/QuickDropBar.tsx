import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileUp, ImageIcon, Upload, X } from 'lucide-react';
import { ToolBadge } from '@/src/components/ToolIcon';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import { GROWTH_STRINGS } from '@/src/i18n/growthStrings';
import { formatBytes } from '@/src/lib/pdf';
import { getToolBySlug } from '@/src/lib/toolsRegistry';

const PDF_QUICK_ACTIONS = [
  'compress-pdf',
  'edit-pdf',
  'pdf-forms',
  'merge-pdf',
  'split-pdf',
  'sign-pdf',
  'pdf-to-word',
  'pdf-to-powerpoint',
  'translate-pdf',
  'grayscale-pdf',
  'protect-pdf',
  'pdf-stats',
];

const IMG_QUICK_ACTIONS = ['images-to-pdf', 'ocr', 'id-card-to-pdf'];

function getOfficeActions(filename: string): string[] | null {
  const lower = filename.toLowerCase();
  if (/\.(docx?|rtf)$/i.test(lower)) return ['word-to-pdf'];
  if (/\.(xlsx?|csv)$/i.test(lower)) return ['excel-to-pdf'];
  if (/\.pptx?$/i.test(lower)) return ['powerpoint-to-pdf'];
  return null;
}

export function QuickDropBar() {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const { lang, toolDisplayName } = useLanguage();
  const g = GROWTH_STRINGS[lang];
  const { setHandoffFile } = useWorkflow();

  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState('');

  const MAX_FILE_BYTES = 150 * 1024 * 1024;
  const DANGEROUS_EXT_RE = /\.(php\d*|phtml|phar|asp|aspx|jsp|cgi|pl|py|rb|sh|bat|cmd|com|exe|dll|msi|scr|vbs|js|mjs|cjs|ps1|jar|htaccess)(\.|$)/i;

  const handleFile = (file: File | undefined | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase().trim();
    if (!lower || file.size === 0 || file.size > MAX_FILE_BYTES || DANGEROUS_EXT_RE.test(lower)) {
      setError(g.quickDropInvalid);
      setSelectedFile(null);
      return;
    }
    const isPdf =
      lower.endsWith('.pdf') &&
      (file.type === '' || file.type === 'application/pdf' || file.type === 'application/octet-stream');
    const isImg =
      /\.(png|jpe?g|webp|bmp|gif|avif|tiff?)$/i.test(lower) &&
      (file.type === '' || (file.type.startsWith('image/') && file.type !== 'image/svg+xml'));
    const isOffice = Boolean(getOfficeActions(lower));
    if (!isPdf && !isImg && !isOffice) {
      setError(g.quickDropInvalid);
      setSelectedFile(null);
      return;
    }
    setError('');
    setSelectedFile(file);
  };

  const launchTool = (slug: string) => {
    if (!selectedFile) return;
    setHandoffFile(selectedFile);
    navigate(`/${slug}`);
  };

  const isImg = selectedFile
    ? selectedFile.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|bmp|gif|avif|tiff?)$/i.test(selectedFile.name)
    : false;
  const officeActions = selectedFile ? getOfficeActions(selectedFile.name) : null;
  const actionSlugs = officeActions ?? (isImg ? IMG_QUICK_ACTIONS : PDF_QUICK_ACTIONS);

  return (
    <section
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        handleFile(e.dataTransfer.files?.[0]);
      }}
      className={`max-w-4xl mx-auto rounded-2xl border transition-all p-4 sm:p-5 ${
        dragActive
          ? 'border-[#0f766e] bg-teal-50/80 dark:bg-teal-950/30 shadow-md'
          : 'border-dashed border-[#b9d2cd] dark:border-[#2a4249] bg-white/85 dark:bg-[#131d20]/90'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf,image/*,.docx,.doc,.xlsx,.xls,.csv,.pptx"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {!selectedFile ? (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-start">
          <div className="flex flex-col sm:flex-row items-center gap-3.5 min-w-0">
            <span className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#0f766e] dark:text-[#2dd4bf] inline-flex items-center justify-center shrink-0 border border-teal-100 dark:border-teal-900/50">
              <Upload className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-[#0f1f24] dark:text-white">
                {g.quickDropTitle}
              </h2>
              <p className="text-xs sm:text-[13px] text-[#556a6f] dark:text-slate-400">
                {g.quickDropSub}
              </p>
              {error && (
                <p className="text-xs font-bold text-rose-600 dark:text-rose-400 mt-1">{error}</p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="nova-btn-primary text-xs sm:text-sm min-h-[40px] px-4 shrink-0 cursor-pointer"
          >
            <FileUp className="w-4 h-4" />
            <span>{g.quickDropBtn}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#e2ecea] dark:border-[#213136]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-9 h-9 rounded-lg bg-[#0f766e] text-white inline-flex items-center justify-center shrink-0">
                {isImg ? <ImageIcon className="w-4 h-4" /> : <FileUp className="w-4 h-4" />}
              </span>
              <div className="min-w-0">
                <p dir="auto" className="text-sm font-extrabold text-[#0f1f24] dark:text-white truncate">
                  {selectedFile.name}
                </p>
                <p className="text-[11px] text-[#556a6f] dark:text-slate-400">
                  {formatBytes(selectedFile.size)} · {g.quickDropReady}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedFile(null)}
              className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#1a282d] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>{g.quickDropClear}</span>
            </button>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 sm:gap-2">
            {actionSlugs.map((slug) => {
              const tool = getToolBySlug(slug);
              if (!tool) return null;
              return (
                <button
                  key={slug}
                  type="button"
                  onClick={() => launchTool(slug)}
                  className="flex items-center gap-1.5 sm:gap-2.5 px-2 py-2 sm:px-3 sm:py-2.5 rounded-xl bg-[#f6faf9] dark:bg-[#0e1619] border border-[#dce8e5] dark:border-[#24363c] hover:border-[#0f766e] dark:hover:border-[#2dd4bf] hover:bg-white dark:hover:bg-[#162226] transition-all text-start cursor-pointer min-w-0"
                >
                  <ToolBadge
                    slug={tool.slug}
                    category={tool.category}
                    iconName={tool.iconName}
                    size="xs"
                  />
                  <span className="text-[11px] sm:text-xs font-bold text-[#0f1f24] dark:text-slate-100 truncate">
                    {toolDisplayName(tool.slug, tool.name)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
