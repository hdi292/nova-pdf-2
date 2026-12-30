import {
  Archive,
  ArrowDownUp,
  ArrowUpDown,
  BarChart3,
  BookOpen,
  Camera,
  ClipboardList,
  Code2,
  Columns2,
  Contrast,
  CreditCard,
  Crop,
  EyeOff,
  FileCode2,
  FileCog,
  FileEdit,
  FileImage,
  FileOutput,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileType2,
  GitCompare,
  Globe,
  Hash,
  HelpCircle,
  ImagePlus,
  Images,
  Languages,
  Layers,
  Layers3,
  LayoutGrid,
  Lock,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  PanelTop,
  PenTool,
  Presentation,
  QrCode,
  RotateCw,
  ScanText,
  Scissors,
  Sheet,
  Sparkles,
  Stamp,
  Table2,
  Trash2,
  Type,
  Unlock,
  UserRound,
  Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const ICON_MAP: Record<string, LucideIcon> = {
  Layers,
  Scissors,
  Minimize2,
  RotateCw,
  FileOutput,
  Trash2,
  ArrowUpDown,
  Hash,
  Stamp,
  Type,
  ImagePlus,
  FileCog,
  QrCode,
  Lock,
  Unlock,
  Images,
  FileImage,
  FileText,
  FileType2,
  Sheet,
  Code2,
  Globe,
  GitCompare,
  Wrench,
  ScanText,
  UserRound,
  Columns2,
  ArrowDownUp,
  EyeOff,
  PenTool,
  MessageSquarePlus,
  Languages,
  CreditCard,
  Camera,
  FileSpreadsheet,
  Sparkles,
  Table2,
  HelpCircle,
  Contrast,
  Maximize2,
  Crop,
  LayoutGrid,
  FilePlus2,
  BarChart3,
  FileEdit,
  ClipboardList,
  Presentation,
  Archive,
  FileCode2,
  PanelTop,
  BookOpen,
  Layers3,
};

const TOOL_COLOR_BY_SLUG: Record<string, string> = {
  // Organize — deep ocean teal & slate-teal
  'merge-pdf': 'bg-[#0f766e]',
  'split-pdf': 'bg-[#0d9488]',
  'rotate-pdf': 'bg-[#0e7490]',
  'extract-pages': 'bg-[#0284c7]',
  'delete-pages': 'bg-[#be123c]',
  'reorder-pages': 'bg-[#115e59]',
  'two-up': 'bg-[#0369a1]',
  'reverse-pdf': 'bg-[#155e75]',
  'booklet-pdf': 'bg-[#0f766e]',

  // Compress / Repair / OCR — botanical emerald & sage
  'compress-pdf': 'bg-[#15803d]',
  'repair-pdf': 'bg-[#166534]',
  ocr: 'bg-[#047857]',

  // Convert — crisp refined tones
  'pdf-to-word': 'bg-[#1e40af]',
  'word-to-pdf': 'bg-[#1e40af]',
  'pdf-to-excel': 'bg-[#15803d]',
  'excel-to-pdf': 'bg-[#15803d]',
  'pdf-to-powerpoint': 'bg-[#b45309]',
  'powerpoint-to-pdf': 'bg-[#b45309]',
  'pdf-to-images': 'bg-[#a16207]',
  'images-to-pdf': 'bg-[#b45309]',
  'pdf-to-text': 'bg-[#0369a1]',
  'pdf-to-html': 'bg-[#c2410c]',
  'html-to-pdf': 'bg-[#9a3412]',
  'pdf-to-pdfa': 'bg-[#1e3a5f]',
  'pdf-to-markdown': 'bg-[#334155]',
  'id-card-to-pdf': 'bg-[#0e7490]',
  'scan-to-pdf': 'bg-[#0f766e]',

  // Edit — refined spruce, slate & deep ocean
  'edit-pdf': 'bg-[#0f766e]',
  'pdf-forms': 'bg-[#0e7490]',
  'header-footer': 'bg-[#475569]',
  'page-numbers': 'bg-[#475569]',
  watermark: 'bg-[#0f4c5c]',
  'add-text': 'bg-[#1e3a5f]',
  'add-image': 'bg-[#0369a1]',
  'add-qr-pdf': 'bg-[#0e7490]',
  'compare-pdf': 'bg-[#1e293b]',
  'sign-pdf': 'bg-[#0f3d4c]',
  'comments-pdf': 'bg-[#0284c7]',

  // Security — deep spruce navy
  'protect-pdf': 'bg-[#1e3a5f]',
  'unlock-pdf': 'bg-[#0f4c5c]',
  'hide-info': 'bg-[#334155]',
  'flatten-pdf': 'bg-[#1e293b]',

  // Create & Arabic — warm copper / emerald / teal
  'resume-builder': 'bg-[#0f766e]',
  'smart-report': 'bg-[#1e40af]',
  'arabic-fixer': 'bg-[#059669]',

  // AI — deep ocean & botanical sage
  'ai-summarize': 'bg-[#0f4c5c]',
  'extract-tables': 'bg-[#047857]',
  'generate-questions': 'bg-[#0369a1]',
  'translate-pdf': 'bg-[#1e3a5f]',
  'pdf-stats': 'bg-[#115e59]',

  // Growth tools
  'grayscale-pdf': 'bg-[#334155]',
  'resize-pdf': 'bg-[#0e7490]',
  'crop-pdf': 'bg-[#0f766e]',
  'four-up': 'bg-[#0369a1]',
  'text-to-pdf': 'bg-[#115e59]',
};

export function getToolBadgeClass(slug: string, category?: string): string {
  if (TOOL_COLOR_BY_SLUG[slug]) return TOOL_COLOR_BY_SLUG[slug];
  switch (category) {
    case 'تنظيم':
      return 'bg-[#0f766e]';
    case 'تحرير':
      return 'bg-[#475569]';
    case 'تحويل':
      return 'bg-[#0284c7]';
    case 'أمان':
      return 'bg-[#1e3a5f]';
    case 'إنشاء':
      return 'bg-[#0d9488]';
    case 'عربي':
      return 'bg-[#059669]';
    case 'ذكاء اصطناعي':
      return 'bg-[#0f4c5c]';
    default:
      return 'bg-[#0f766e]';
  }
}

export function NovaLogoMark({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <img
      src="/nova-logo.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`${className} rounded-lg object-cover shrink-0`}
    />
  );
}

export function ToolIcon({
  name,
  className = 'w-5 h-5',
}: {
  name: string;
  className?: string;
}) {
  const Icon = ICON_MAP[name] || FileText;
  return <Icon className={className} />;
}

export function ToolBadge({
  slug,
  category,
  iconName,
  size = 'md',
}: {
  slug: string;
  category?: string;
  iconName: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'card';
}) {
  const color = getToolBadgeClass(slug, category);
  const box =
    size === 'xs'
      ? 'w-7 h-7 rounded-md'
      : size === 'sm'
      ? 'w-8 h-8 rounded-lg'
      : size === 'card'
      ? 'w-8 h-8 sm:w-10 sm:h-10 rounded-lg'
      : size === 'lg'
      ? 'w-12 h-12 rounded-xl'
      : 'w-10 h-10 rounded-lg';
  const iconSize =
    size === 'xs'
      ? 'w-3.5 h-3.5'
      : size === 'sm'
      ? 'w-4 h-4'
      : size === 'card'
      ? 'w-4 h-4 sm:w-5 sm:h-5'
      : size === 'lg'
      ? 'w-6 h-6'
      : 'w-5 h-5';

  return (
    <span
      className={`${box} ${color} text-white inline-flex items-center justify-center shrink-0 shadow-xs`}
    >
      <ToolIcon name={iconName} className={iconSize} />
    </span>
  );
}
