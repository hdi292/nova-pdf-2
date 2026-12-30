import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  FileText,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { formatBytes } from '@/src/lib/pdf';
import { FILE_UPLOAD_LIMITS, getMobileFileWarning } from '@/src/lib/privacyGuard';

interface FileDropProps {
  files: File[];
  onFilesChange: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  label?: string;
  helperText?: string;
  allowReorder?: boolean;
}

export function FileDrop({
  files,
  onFilesChange,
  accept = 'application/pdf,.pdf',
  multiple = false,
  label,
  helperText,
  allowReorder = false,
}: FileDropProps) {
  const { lang, x } = useLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState('');

  const effectiveLabel = label ?? x.dropDefault;
  const effectiveHelper = helperText ?? x.dropHelper;
  const totalSize = files.reduce((sum, f) => sum + f.size, 0);
  const mobileWarning = files.length > 0 ? getMobileFileWarning(files, lang) : '';

  const MAX_UPLOAD_SIZE_BYTES = FILE_UPLOAD_LIMITS.MAX_FILE_BYTES;
  const DANGEROUS_EXT_RE = /\.(php\d*|phtml|phar|asp|aspx|cer|csr|jsp|jspx|cgi|pl|py|rb|sh|bash|zsh|bat|cmd|com|exe|dll|msi|scr|vbs|vbe|js|mjs|cjs|jse|wsf|ps1|psm1|jar|war|htaccess|htpasswd)(\.|$)/i;

  const validateAndAdd = (incoming: FileList | File[]) => {
    setError('');
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const wantsPdfOnly =
      accept.includes('pdf') &&
      !accept.includes('image') &&
      !accept.includes('.docx') &&
      !accept.includes('.xlsx') &&
      !accept.includes('.pptx');
    const wantsImageOnly = accept.startsWith('image') && !accept.includes('pdf');
    const wantsOfficeOnly =
      !wantsPdfOnly &&
      !wantsImageOnly &&
      (/\.(docx?|xlsx?|csv|pptx?)/i.test(accept) ||
        accept.includes('wordprocessingml') ||
        accept.includes('spreadsheetml') ||
        accept.includes('presentationml'));

    const accepted = list.filter((f) => {
      const lowerName = f.name.toLowerCase().trim();
      if (!lowerName || f.size === 0 || f.size > MAX_UPLOAD_SIZE_BYTES) return false;
      if (DANGEROUS_EXT_RE.test(lowerName)) return false;

      if (wantsPdfOnly) {
        const hasPdfExt = lowerName.endsWith('.pdf');
        const safeMime =
          f.type === '' ||
          f.type === 'application/pdf' ||
          f.type === 'application/x-pdf' ||
          f.type === 'application/octet-stream';
        return hasPdfExt && safeMime;
      }
      if (wantsImageOnly) {
        const hasImgExt = /\.(png|jpe?g|webp|bmp|gif|avif|tiff?|heic|heif)$/i.test(lowerName);
        const safeMime = f.type === '' || f.type.startsWith('image/') || f.type === 'application/octet-stream';
        return hasImgExt && safeMime && f.type !== 'image/svg+xml';
      }
      if (wantsOfficeOnly) {
        return /\.(docx?|txt|html?|xlsx?|csv|pptx)$/i.test(lowerName);
      }
      return /\.(pdf|png|jpe?g|webp|bmp|gif|avif|tiff?|heic|heif|docx?|xlsx?|csv|pptx?|txt|html?|md|json|zip)$/i.test(
        lowerName
      );
    });

    if (accepted.length === 0) {
      setError(
        wantsPdfOnly
          ? x.invalidPdf
          : wantsImageOnly
          ? x.invalidImage
          : wantsOfficeOnly
          ? x.invalidOffice
          : x.invalidFormat
      );
      return;
    }

    if (multiple) {
      onFilesChange([...files, ...accepted]);
    } else {
      onFilesChange([accepted[0]]);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    validateAndAdd(e.dataTransfer.files);
  };

  const removeAt = (idx: number) => {
    onFilesChange(files.filter((_, i) => i !== idx));
  };

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= files.length) return;
    const copy = [...files];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    onFilesChange(copy);
  };

  return (
    <div className="space-y-3">
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDragActive(false);
        }}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center cursor-pointer transition-colors ${
          dragActive
            ? 'border-[#0f766e] bg-teal-50/70 dark:bg-teal-950/30'
            : 'border-[#c4d6d3] dark:border-[#293d43] bg-[#f7faf9] dark:bg-[#0e1619] hover:border-[#0f766e]/70 hover:bg-teal-50/30 dark:hover:bg-[#162327]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          onChange={(e) => {
            if (e.target.files) validateAndAdd(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />

        <div className="w-12 h-12 mx-auto rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-[#0f766e] dark:text-[#2dd4bf] flex items-center justify-center mb-3">
          <UploadCloud className="w-6 h-6" />
        </div>

        <p className="text-sm sm:text-base font-bold text-[#0f1f24] dark:text-slate-100">
          {effectiveLabel}
        </p>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          {effectiveHelper}
        </p>

        <span className="mt-4 inline-flex items-center justify-center min-h-[44px] px-6 rounded-lg bg-[#0f766e] text-white text-sm font-bold hover:bg-[#115e59] shadow-xs transition-colors">
          {x.browseFiles}
        </span>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center tabular-nums">
        {lang === 'ar'
          ? `الحد الأقصى للملف: ${Math.round(FILE_UPLOAD_LIMITS.MAX_FILE_BYTES / (1024 * 1024))} MB · يُنصح بأقل من ${FILE_UPLOAD_LIMITS.WARN_PAGE_COUNT} صفحة للأداء الأسرع على الجوال`
          : `Max file size: ${Math.round(FILE_UPLOAD_LIMITS.MAX_FILE_BYTES / (1024 * 1024))} MB · Recommended under ${FILE_UPLOAD_LIMITS.WARN_PAGE_COUNT} pages for smooth mobile processing`}
      </p>

      {error && (
        <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}

      {mobileWarning && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300 leading-relaxed"
        >
          {mobileWarning}
        </div>
      )}

      {files.length > 0 && (
        <div className="space-y-2">
          {files.length > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 px-1">
              <span className="tabular-nums font-semibold">
                {files.length} {x.filesCount} · {x.totalSize}: {formatBytes(totalSize)}
              </span>
              <button
                type="button"
                onClick={() => onFilesChange([])}
                className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
              >
                {x.clearAll}
              </button>
            </div>
          )}

          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {files.map((file, idx) => (
              <div
                key={`${file.name}-${idx}-${file.size}`}
                className="flex items-center justify-between gap-3 px-3.5 py-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-[#0f766e] dark:text-[#2dd4bf] flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p dir="auto" className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {file.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span dir="ltr" className="inline-block">{formatBytes(file.size)}</span>
                      {multiple && files.length > 1 ? ` · #${idx + 1}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {allowReorder && files.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          move(idx, -1);
                        }}
                        disabled={idx === 0}
                        aria-label={x.moveUp}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          move(idx, 1);
                        }}
                        disabled={idx === files.length - 1}
                        aria-label={x.moveDown}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeAt(idx);
                    }}
                    aria-label={x.deleteFile}
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
