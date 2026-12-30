import { useEffect, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { Eye, EyeOff, Loader2, Lock, Unlock } from 'lucide-react';
import { FileDrop } from '@/src/components/FileDrop';
import { ProgressBar, StatusAlert } from '@/src/components/ProgressBar';
import type { PreviewHandler } from '@/src/components/ToolRunner';
import { useLanguage } from '@/src/contexts/LanguageContext';
import { TOOL_FEATURE_STRINGS } from '@/src/i18n/toolFeatureStrings';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import {
  NOVA_LOCK_V2_MARKER,
  baseName,
  canvasToBytes,
  decryptBytesFromLockedPdf,
  encryptBytesToVaultBinary,
  getAdaptiveRenderScale,
  hasRawPdfEncryptMarker,
  isNovaVaultPdf,
  releaseCanvas,
  renderArabicTextToPngBytes,
  yieldToMain,
} from '@/src/lib/pdf';
import { destroyPdfJsDocument, loadPdfJsDocument, renderPageToCanvas } from '@/src/lib/pdfWorker';
import { RedactPanel } from '@/src/components/tools/RedactPanel';

export function SecurityTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  const { lang, x } = useLanguage();
  const f = TOOL_FEATURE_STRINGS[lang];
  const { consumeHandoffFile } = useWorkflow();
  const [files, setFiles] = useState<File[]>([]);
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [protectMode, setProtectMode] = useState<'standard' | 'aes'>('standard');
  const [protectAddWm, setProtectAddWm] = useState(false);
  const [protectAllowPrint, setProtectAllowPrint] = useState(true);
  const [protectWmText, setProtectWmText] = useState(lang === 'ar' ? 'نسخة محمية — ممنوع النسخ' : 'PROTECTED COPY');
  const [allowStripPermissions, setAllowStripPermissions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    const incoming = consumeHandoffFile();
    if (incoming) {
      setFiles([incoming]);
      setSuccess(`${x.receivedFile}: "${incoming.name}"`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  useEffect(() => {
    setError('');
  }, [files, slug]);

  const protectSingleFile = async (
    file: File,
    wmCanvasImg: HTMLImageElement | null,
    onStepProgress: (pct: number) => void
  ): Promise<{ filename: string; bytes: Uint8Array; pageCount: number }> => {
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    if (protectMode === 'standard') {
      let pdfJsDoc: Awaited<ReturnType<typeof loadPdfJsDocument>>;
      try {
        pdfJsDoc = await loadPdfJsDocument(rawBytes);
      } catch (loadErr) {
        const msg = loadErr instanceof Error ? loadErr.message.toLowerCase() : '';
        if (msg.includes('password') || msg.includes('encrypt') || hasRawPdfEncryptMarker(rawBytes)) {
          throw new Error(
            lang === 'ar'
              ? `الملف "${file.name}" محمي مسبقاً بكلمة مرور. فكّه أولاً عبر أداة "فك الحماية" ثم أعد قفله بكلمة جديدة.`
              : `"${file.name}" is already password-protected. Unlock it first before setting a new password.`
          );
        }
        throw loadErr;
      }

      let out: Uint8Array;
      let pageCount = 0;
      try {
        pageCount = pdfJsDoc.numPages;
        const randBytes = crypto.getRandomValues(new Uint8Array(16));
        const randomOwnerPassword = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
        const scale = getAdaptiveRenderScale(pageCount, 2.2);

        let pdfOut: jsPDF | null = null;
        for (let i = 1; i <= pageCount; i++) {
          const origPage = await pdfJsDoc.getPage(i);
          const origVp = origPage.getViewport({ scale: 1 });
          const canvas = await renderPageToCanvas(pdfJsDoc, i, scale);
          if (wmCanvasImg) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              const wmW = canvas.width * 0.65;
              const wmH = (wmCanvasImg.naturalHeight / Math.max(1, wmCanvasImg.naturalWidth)) * wmW;
              ctx.drawImage(wmCanvasImg, (canvas.width - wmW) / 2, (canvas.height - wmH) / 2, wmW, wmH);
            }
          }
          const jpg = await canvasToBytes(canvas, 'image/jpeg', 0.91);
          releaseCanvas(canvas);

          const orient = origVp.width > origVp.height ? 'l' : 'p';
          if (!pdfOut) {
            pdfOut = new jsPDF({
              orientation: orient,
              unit: 'pt',
              format: [origVp.width, origVp.height],
              compress: true,
              encryption: {
                userPassword: password,
                ownerPassword: randomOwnerPassword,
                userPermissions: protectAllowPrint ? ['print'] : [],
              },
            });
          } else {
            pdfOut.addPage([origVp.width, origVp.height], orient);
          }
          pdfOut.addImage(jpg, 'JPEG', 0, 0, origVp.width, origVp.height, undefined, 'FAST');
          onStepProgress(Math.round(15 + (i / pageCount) * 80));
          await yieldToMain();
        }

        if (!pdfOut) throw new Error('تعذر إنشاء الملف المحمي.');
        out = new Uint8Array(pdfOut.output('arraybuffer'));
      } finally {
        await destroyPdfJsDocument(pdfJsDoc);
      }
      return { filename: `${baseName(file.name)}-protected.pdf`, bytes: out, pageCount };
    }

    const vaultBin = await encryptBytesToVaultBinary(rawBytes, password);
    const cover = await PDFDocument.create();
    cover.setTitle(`محمي: ${file.name}`);
    cover.setSubject(NOVA_LOCK_V2_MARKER);
    cover.setProducer('Nova PDF AES-256 Vault');
    await cover.attach(vaultBin, 'nova-vault.bin', {
      mimeType: 'application/octet-stream',
      description: NOVA_LOCK_V2_MARKER,
    });
    const page = cover.addPage([595.28, 841.89]);
    const msg = await renderArabicTextToPngBytes({
      text: `خزنة PDF مشفّرة (AES-256)\n\nاسم الملف: ${file.name}\nتم تشفير نسختك الأصلية بنسبة 100% محلياً داخل متصفحك.\n\nلفتح واسترجاع الملف الأصلي بالكامل:\nافتح أداة "فك الحماية" في موقع Nova PDF\nوأدخل كلمة المرور الصحيحة.`,
      fontSize: 22,
      color: '#1e1b4b',
      backgroundColor: '#eef2ff',
      borderColor: '#6366f1',
      paddingX: 32,
      paddingY: 32,
      maxWidth: 460,
      scale: 2.2,
    });
    const img = await cover.embedPng(msg.bytes);
    const w = Math.min(480, img.width);
    const h = (img.height / img.width) * w;
    page.drawImage(img, { x: (595.28 - w) / 2, y: 420 - h / 2, width: w, height: h });
    onStepProgress(100);
    const out = await cover.save({ useObjectStreams: true });
    return { filename: `${baseName(file.name)}.locked.pdf`, bytes: out, pageCount: 1 };
  };

  const handleProtect = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    if (password.length < 4) {
      return setError(
        lang === 'ar'
          ? 'يرجى إدخال كلمة مرور لا تقل عن 4 أحرف لحماية الملف.'
          : 'Please enter a password of at least 4 characters.'
      );
    }
    if (protectMode === 'standard' && !/^[\x20-\x7E]+$/.test(password)) {
      return setError(
        lang === 'ar'
          ? 'في القفل القياسي الذي يفتح في كل البرامج والهواتف، اكتب كلمة المرور بأحرف إنجليزية وأرقام ورموز (أو اختر خزنة AES-256 لكلمات المرور العربية).'
          : 'Standard PDF lock requires ASCII letters, numbers, or symbols. Use AES-256 Vault for non-Latin passwords.'
      );
    }

    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(5);
    setProgressLabel('');
    try {
      let wmCanvasImg: HTMLImageElement | null = null;
      if (protectMode === 'standard' && protectAddWm) {
        const wm = await renderArabicTextToPngBytes({
          text: protectWmText.trim() || 'نسخة محمية — ممنوع النسخ',
          fontSize: 36,
          color: 'rgba(15,118,110,0.22)',
          bold: true,
          scale: 2.0,
        });
        const blobCopy = new Uint8Array(wm.bytes.byteLength);
        blobCopy.set(wm.bytes);
        const wmUrl = URL.createObjectURL(new Blob([blobCopy], { type: 'image/png' }));
        try {
          wmCanvasImg = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('wm-load-failed'));
            img.src = wmUrl;
          });
        } finally {
          URL.revokeObjectURL(wmUrl);
        }
      }

      if (files.length === 1) {
        const res = await protectSingleFile(files[0], wmCanvasImg, (p) => setProgress(p));
        setProgress(100);
        onPreview({
          kind: 'pdf',
          filename: res.filename,
          bytes: res.bytes,
          mime: 'application/pdf',
          originalSize: files[0].size,
          summaryNote:
            protectMode === 'standard'
              ? lang === 'ar'
                ? `مقفل بكلمة مرور قياسية · ${res.pageCount} صفحة`
                : `Password-locked PDF · ${res.pageCount} pages`
              : 'خزنة AES-256 تحفظ الأصل 100%',
        });
        setSuccess(
          protectMode === 'standard'
            ? lang === 'ar'
              ? 'تم قفل الملف بكلمة مرور قياسية بنجاح — لن يُفتح في أي جهاز أو برنامج إلا بكلمتك السرية.'
              : 'PDF locked with a standard open password — no viewer will open it without your password.'
            : 'تم إنشاء خزنة AES-256 بنجاح. لن تُفك إلا عبر أداة «فك الحماية» وبكلمة المرور الصحيحة.'
        );
        return;
      }

      const zip = new JSZip();
      const entries: { name: string; bytes: Uint8Array; mime: string }[] = [];
      let totalOrigSize = 0;

      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        totalOrigSize += file.size;
        setProgressLabel(
          lang === 'ar'
            ? `معالجة ملف ${idx + 1} من ${files.length}: ${file.name}`
            : `Processing ${idx + 1} of ${files.length}: ${file.name}`
        );
        const res = await protectSingleFile(file, wmCanvasImg, (subPct) => {
          const overall = ((idx + subPct / 100) / files.length) * 95;
          setProgress(Math.round(overall));
        });
        zip.file(res.filename, res.bytes);
        entries.push({ name: res.filename, bytes: res.bytes, mime: 'application/pdf' });
        await yieldToMain();
      }

      const zipBytes = await zip.generateAsync({ type: 'uint8array' });
      setProgress(100);
      onPreview({
        kind: 'zip',
        filename: `nova-protected-${files.length}-files.zip`,
        bytes: zipBytes,
        mime: 'application/zip',
        originalSize: totalOrigSize,
        summaryNote:
          lang === 'ar'
            ? `حماية دفعة من ${files.length} ملفات`
            : `Batch locked ${files.length} PDFs`,
        zipEntries: entries,
      });
      setSuccess(
        lang === 'ar'
          ? `تمت حماية ${files.length} ملفات بنجاح في حزمة ZIP — يمكنك معاينة كل ملف أدناه قبل التحميل.`
          : `Protected ${files.length} PDFs in a ZIP archive — preview any file below before downloading.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حدث خطأ أثناء حماية الملف.');
    } finally {
      setLoading(false);
      setProgressLabel('');
    }
  };

  const handleUnlock = async () => {
    if (!files[0]) return setError(x.errSelectPdfFirst);
    setLoading(true);
    setError('');
    setSuccess('');
    setProgress(20);
    try {
      const rawBytes = new Uint8Array(await files[0].arrayBuffer());
      let meta: PDFDocument | null = null;
      let isVault = false;
      try {
        meta = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
        isVault = isNovaVaultPdf(meta);
      } catch {
        meta = null;
        isVault = false;
      }

      if (isVault) {
        if (!password) {
          setError(x.errEnterPwd);
          return;
        }
        const decrypted = await decryptBytesFromLockedPdf(rawBytes, password);
        if (decrypted) {
          setProgress(100);
          onPreview({
            kind: 'pdf',
            filename: `${baseName(files[0].name).replace(/\.locked$/i, '')}-unlocked.pdf`,
            bytes: decrypted,
            mime: 'application/pdf',
            originalSize: files[0].size,
            summaryNote: 'فك تشفير خزنة AES-256',
          });
          setSuccess('تم التحقق من كلمة المرور وفك تشفير الملف الأصلي بنجاح.');
          return;
        }
      }

      const isPdfEncrypted = meta ? meta.isEncrypted || hasRawPdfEncryptMarker(rawBytes) : hasRawPdfEncryptMarker(rawBytes);
      if (!isPdfEncrypted) {
        setError(
          lang === 'ar'
            ? 'هذا الملف غير محمي بكلمة مرور أصلاً (ملف مفتوح مسبقاً)، ولا يقبل الرمز لأنّه غير مقفل.'
            : 'This PDF is not password-protected (it is already unlocked).'
        );
        return;
      }

      // Probe whether an open/user password is actually required
      let opensWithoutPassword = false;
      try {
        const probeDoc = await loadPdfJsDocument(rawBytes);
        opensWithoutPassword = true;
        await destroyPdfJsDocument(probeDoc);
      } catch {
        opensWithoutPassword = false;
      }

      if (opensWithoutPassword && !allowStripPermissions) {
        setError(
          lang === 'ar'
            ? 'هذا الملف يفتح بدون كلمة مرور (مقيّد لصلاحيات الطباعة/النسخ فقط). لإزالة قيود الصلاحيات فعّل خيار «إزالة قيود الطباعة والنسخ» بالأسفل.'
            : 'This file has no open password (only print/copy restrictions). Enable the option below to strip permission restrictions.'
        );
        return;
      }

      if (!opensWithoutPassword && !password) {
        setError(x.errEnterPwd);
        return;
      }

      const pdfJsDoc = await loadPdfJsDocument(rawBytes, opensWithoutPassword ? undefined : password);
      let out: Uint8Array;
      try {
        const outDoc = await PDFDocument.create();
        const unlockScale = getAdaptiveRenderScale(pdfJsDoc.numPages, 2.3);
        for (let i = 1; i <= pdfJsDoc.numPages; i++) {
          const origPage = await pdfJsDoc.getPage(i);
          const origVp = origPage.getViewport({ scale: 1 });
          const canvas = await renderPageToCanvas(pdfJsDoc, i, unlockScale);
          const imgBytes = await canvasToBytes(canvas, 'image/jpeg', 0.92);
          releaseCanvas(canvas);
          const img = await outDoc.embedJpg(imgBytes);
          const page = outDoc.addPage([origVp.width, origVp.height]);
          page.drawImage(img, {
            x: 0,
            y: 0,
            width: origVp.width,
            height: origVp.height,
          });
          setProgress(Math.round((i / pdfJsDoc.numPages) * 100));
          await yieldToMain();
        }
        out = await outDoc.save({ useObjectStreams: true });
      } finally {
        await destroyPdfJsDocument(pdfJsDoc);
      }
      onPreview({
        kind: 'pdf',
        filename: `${baseName(files[0].name)}-unlocked.pdf`,
        bytes: out,
        mime: 'application/pdf',
        originalSize: files[0].size,
        summaryNote: opensWithoutPassword ? 'تمت إزالة قيود الصلاحيات' : 'ملف مفتوح بدون كلمة مرور',
      });
      setSuccess(
        opensWithoutPassword
          ? 'تمت إزالة قيود النسخ والطباعة. راجع الملف بالأسفل قبل التحميل.'
          : 'تم التحقق من كلمة المرور وفك الحماية بنجاح. راجع الصفحات بالأسفل قبل التحميل.'
      );
    } catch (e) {
      setError(
        e instanceof Error && e.message.includes('مرور')
          ? e.message
          : x.errWrongPwd
      );
    } finally {
      setLoading(false);
    }
  };

  if (slug === 'hide-info') {
    return <RedactPanel onPreview={onPreview} />;
  }

  return (
    <div className="space-y-5">
      <FileDrop
        files={files}
        onFilesChange={setFiles}
        multiple={slug === 'protect-pdf'}
        label={
          slug === 'protect-pdf'
            ? lang === 'ar'
              ? 'اسحب ملف PDF أو عدة ملفات لحمايتها دفعة واحدة'
              : 'Drop one or multiple PDFs to protect in batch'
            : undefined
        }
      />

      <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
        {slug === 'protect-pdf' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setProtectMode('standard')}
                className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                  protectMode === 'standard'
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {lang === 'ar'
                  ? 'قفل قياسي بكلمة مرور (يفتح في كل البرامج)'
                  : 'Standard PDF Lock (all viewers)'}
              </button>
              <button
                type="button"
                onClick={() => setProtectMode('aes')}
                className={`min-h-[42px] px-4 rounded-xl text-sm font-semibold cursor-pointer ${
                  protectMode === 'aes'
                    ? 'bg-[#0f766e] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                {lang === 'ar'
                  ? 'خزنة AES-256 (تحفظ الأصل 100%)'
                  : 'AES-256 Vault (100% lossless)'}
              </button>
            </div>

            {protectMode === 'standard' ? (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {lang === 'ar'
                    ? 'يُقفل الملف بكلمة مرور قياسية تمنع فتحه تماماً في الجوال ومتصفح Chrome وأي قارئ PDF وأداة فك الحماية إلا بهذا الرمز.'
                    : 'Locks your PDF with a standard open password enforced by mobile viewers, Chrome, Acrobat, and Unlock PDF.'}
                </p>
                <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={protectAllowPrint}
                      onChange={(e) => setProtectAllowPrint(e.target.checked)}
                      className="accent-[#0f766e]"
                    />
                    <span>{lang === 'ar' ? 'السماح بالطباعة بعد إدخال الرمز' : 'Allow printing after unlock'}</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={protectAddWm}
                      onChange={(e) => setProtectAddWm(e.target.checked)}
                      className="accent-[#0f766e]"
                    />
                    <span>{lang === 'ar' ? 'إضافة علامة مائية للحماية من النسخ' : 'Add protection watermark'}</span>
                  </label>
                </div>
                {protectAddWm && (
                  <div className="max-w-md">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {f.protectCustomWm}
                    </label>
                    <input
                      value={protectWmText}
                      onChange={(e) => setProtectWmText(e.target.value)}
                      className="nova-input"
                    />
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'ar'
                  ? 'تُشفّر نسختك الأصلية بخوارزمية AES-256-GCM وتُحفظ داخل ملف .locked.pdf يُسترجع بالكامل بنفس جودته الأصلية عبر أداة «فك الحماية» فقط (ويدعم كلمات المرور العربية).'
                  : 'Encrypts your exact original PDF with AES-256-GCM inside a .locked.pdf vault unlocked exclusively via Nova PDF.'}
              </p>
            )}
          </div>
        )}

        <div className="max-w-md space-y-2">
          <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
            {slug === 'protect-pdf' ? 'كلمة مرور الحماية' : 'كلمة المرور لفك الحماية'}
          </label>
          <div className="relative">
            <input
              type={showPwd ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                slug === 'protect-pdf' && protectMode === 'standard'
                  ? lang === 'ar'
                    ? 'مثال: Pass@2026 (إنجليزي وأرقام)'
                    : 'e.g. Pass@2026'
                  : 'أدخل كلمة المرور...'
              }
              dir="auto"
              className="nova-input pe-11"
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label="إظهار أو إخفاء كلمة المرور"
              className="absolute end-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {slug === 'unlock-pdf' && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={allowStripPermissions}
                onChange={(e) => setAllowStripPermissions(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>
                {lang === 'ar'
                  ? 'إزالة قيود الطباعة والنسخ إذا كان الملف يفتح بلا كلمة مرور'
                  : 'Strip print/copy restrictions on permission-only PDFs'}
              </span>
            </label>
          )}
          {slug === 'protect-pdf' && password.length > 0 && (() => {
            const hasMixed = /[a-zA-Z]/.test(password) && /\d/.test(password);
            const isStrong = password.length >= 10 && hasMixed;
            const isFair = password.length >= 6;
            const pct = isStrong ? 100 : isFair ? 60 : 28;
            const barClass = isStrong ? 'bg-emerald-600' : isFair ? 'bg-amber-500' : 'bg-rose-500';
            const label = isStrong ? f.pwdStrong : isFair ? f.pwdFair : f.pwdWeak;
            return (
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className={`h-full transition-all ${barClass}`} style={{ width: `${pct}%` }} />
                </div>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{label}</p>
              </div>
            );
          })()}
        </div>
      </div>

      {loading && <ProgressBar value={progress} label={progressLabel || undefined} />}
      <StatusAlert error={error} success={success} />

      <button
        type="button"
        disabled={loading || !files[0]}
        onClick={slug === 'protect-pdf' ? handleProtect : handleUnlock}
        className="nova-btn-primary w-full sm:w-auto"
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : slug === 'protect-pdf' ? (
          <Lock className="w-4 h-4" />
        ) : (
          <Unlock className="w-4 h-4" />
        )}
        <span>{slug === 'protect-pdf' ? 'حماية ومعاينة الملف' : 'فك الحماية ومعاينة الملف'}</span>
      </button>
    </div>
  );
}
