import { Suspense, useEffect, useRef, useState } from 'react';
import { Bell, Loader2, X } from 'lucide-react';
import { ResultPreview, type PreviewPayload } from '@/src/components/ResultPreview';
import { useWorkflow } from '@/src/contexts/WorkflowContext';
import {
  dismissNotifyBanner,
  isNotifyBannerDismissed,
  notifyTaskComplete,
} from '@/src/lib/notifications';
import { lazyWithRetry } from '@/src/lib/lazyWithRetry';
import { downloadBlob } from '@/src/lib/pdf';
import type { ToolDef } from '@/src/lib/toolsRegistry';

const OrganizeTools = lazyWithRetry(() =>
  import('@/src/components/tools/OrganizeTools').then((m) => ({ default: m.OrganizeTools }))
);
const EditTools = lazyWithRetry(() =>
  import('@/src/components/tools/EditTools').then((m) => ({ default: m.EditTools }))
);
const ConvertTools = lazyWithRetry(() =>
  import('@/src/components/tools/ConvertTools').then((m) => ({ default: m.ConvertTools }))
);
const SecurityTools = lazyWithRetry(() =>
  import('@/src/components/tools/SecurityTools').then((m) => ({ default: m.SecurityTools }))
);
const CreateTools = lazyWithRetry(() =>
  import('@/src/components/tools/CreateTools').then((m) => ({ default: m.CreateTools }))
);
const AiTools = lazyWithRetry(() =>
  import('@/src/components/tools/AiTools').then((m) => ({ default: m.AiTools }))
);
const GrowthTools = lazyWithRetry(() =>
  import('@/src/components/tools/GrowthTools').then((m) => ({ default: m.GrowthTools }))
);
const VisualPdfTools = lazyWithRetry(() =>
  import('@/src/components/tools/VisualPdfTools').then((m) => ({ default: m.VisualPdfTools }))
);
const OfficeAndArchiveTools = lazyWithRetry(() =>
  import('@/src/components/tools/OfficeAndArchiveTools').then((m) => ({
    default: m.OfficeAndArchiveTools,
  }))
);
const TranslateTool = lazyWithRetry(() =>
  import('@/src/components/tools/TranslateTool').then((m) => ({ default: m.TranslateTool }))
);
const FlattenPdfPanel = lazyWithRetry(() =>
  import('@/src/components/tools/FlattenPdfPanel').then((m) => ({ default: m.FlattenPdfPanel }))
);

const GROWTH_SLUGS = new Set([
  'grayscale-pdf',
  'resize-pdf',
  'crop-pdf',
  'four-up',
  'text-to-pdf',
  'pdf-stats',
]);

const VISUAL_SLUGS = new Set(['edit-pdf', 'pdf-forms']);

const OFFICE_ARCHIVE_SLUGS = new Set([
  'word-to-pdf',
  'excel-to-pdf',
  'powerpoint-to-pdf',
  'pdf-to-powerpoint',
  'pdf-to-pdfa',
  'pdf-to-markdown',
]);

export type PreviewHandler = (payload: PreviewPayload | null) => void;

function ToolModuleFallback() {
  return (
    <div className="min-h-[240px] flex items-center justify-center">
      <Loader2 className="w-6 h-6 animate-spin text-[#0f766e] dark:text-[#2dd4bf]" />
    </div>
  );
}

export function ToolRunner({ tool }: { tool: ToolDef }) {
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const {
    autoDownload,
    notifyOnComplete,
    notificationPermission,
    enableCompletionNotifications,
  } = useWorkflow();
  const [bannerDismissed, setBannerDismissed] = useState(() => isNotifyBannerDismissed());
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPreview(null);
  }, [tool.slug]);

  useEffect(() => {
    if (preview) {
      setTimeout(() => {
        previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  }, [preview]);

  const handlePreview: PreviewHandler = (payload) => {
    if (!payload) {
      setPreview(null);
      return;
    }
    setPreview(payload);
    if (autoDownload) {
      const copy = new Uint8Array(payload.bytes.byteLength);
      copy.set(payload.bytes);
      downloadBlob(new Blob([copy], { type: payload.mime }), payload.filename);
    }
    if (notifyOnComplete) {
      void notifyTaskComplete({
        title: `اكتمل: ${tool.name}`,
        body: autoDownload
          ? `تم تجهيز "${payload.filename}" وبدأ التحميل التلقائي.`
          : `تم تجهيز "${payload.filename}" وهو جاهز للمعاينة والتحميل.`,
        tag: `nova-tool-${tool.slug}`,
        url: `/${tool.slug}`,
      });
    }
  };

  const renderTool = () => {
    if (GROWTH_SLUGS.has(tool.slug)) {
      return <GrowthTools slug={tool.slug} onPreview={handlePreview} />;
    }
    if (VISUAL_SLUGS.has(tool.slug)) {
      return <VisualPdfTools slug={tool.slug} onPreview={handlePreview} />;
    }
    if (OFFICE_ARCHIVE_SLUGS.has(tool.slug)) {
      return <OfficeAndArchiveTools slug={tool.slug} onPreview={handlePreview} />;
    }
    if (tool.slug === 'translate-pdf') {
      return <TranslateTool onPreview={handlePreview} />;
    }
    if (tool.slug === 'flatten-pdf') {
      return <FlattenPdfPanel onPreview={handlePreview} />;
    }
    if (tool.group === 'organize') return <OrganizeTools slug={tool.slug} onPreview={handlePreview} />;
    if (tool.group === 'edit') return <EditTools slug={tool.slug} onPreview={handlePreview} />;
    if (tool.group === 'convert') return <ConvertTools slug={tool.slug} onPreview={handlePreview} />;
    if (tool.group === 'security') return <SecurityTools slug={tool.slug} onPreview={handlePreview} />;
    if (tool.group === 'create') return <CreateTools slug={tool.slug} onPreview={handlePreview} />;
    if (tool.group === 'ai') return <AiTools slug={tool.slug} onPreview={handlePreview} />;
    return null;
  };

  return (
    <div>
      <Suspense fallback={<ToolModuleFallback />}>{renderTool()}</Suspense>

      {notificationPermission === 'default' && !bannerDismissed && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] text-xs text-[#162a2f] dark:text-slate-100">
          <span className="inline-flex items-center gap-2 font-semibold">
            <Bell className="w-3.5 h-3.5 text-[#0f766e] dark:text-[#2dd4bf] shrink-0" />
            <span>فعّل الإشعارات ليصلك تنبيه إذا غادرت الموقع أثناء المعالجة أو التحميل.</span>
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                await enableCompletionNotifications();
                setBannerDismissed(true);
              }}
              className="min-h-[28px] px-3 rounded-lg bg-[#0f766e] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
            >
              تفعيل
            </button>
            <button
              type="button"
              aria-label="إخفاء"
              onClick={() => {
                dismissNotifyBanner();
                setBannerDismissed(true);
              }}
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {preview && (
        <div ref={previewRef} className="scroll-mt-6">
          <ResultPreview
            result={preview}
            toolSlug={tool.slug}
            toolName={tool.name}
            onClose={() => setPreview(null)}
          />
        </div>
      )}
    </div>
  );
}
