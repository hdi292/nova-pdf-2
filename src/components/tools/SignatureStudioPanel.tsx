import { useEffect, useMemo, useRef, useState } from 'react';
import { Shuffle, PenTool, Sparkles } from 'lucide-react';
import {
  ensureSignatureFontsLoaded,
  renderSignatureToCanvas,
  SIGNATURE_STYLE_DEFS,
  type HandwrittenCategory,
  type SignaturePenType,
  type SignatureStyleDef,
} from '@/src/lib/handwrittenSignatures';

interface SignatureStudioPanelProps {
  name: string;
  onNameChange: (val: string) => void;
  selectedStyleId: string;
  onSelectStyleId: (id: string) => void;
  color: string;
  onColorChange: (hex: string) => void;
  penType: SignaturePenType;
  onPenTypeChange: (pen: SignaturePenType) => void;
  strokeWeight: number;
  onStrokeWeightChange: (w: number) => void;
  includeFlourish: boolean;
  onIncludeFlourishChange: (v: boolean) => void;
  extraTiltDeg: number;
  onExtraTiltDegChange: (deg: number) => void;
  variationSeed: number;
  onShuffle: () => void;
}

const CATEGORIES: { id: HandwrittenCategory; label: string }[] = [
  { id: 'all', label: 'الكل (16)' },
  { id: 'sharp', label: 'حاد ومتقاطع' },
  { id: 'flowing', label: 'انسيابي متصل' },
  { id: 'layered', label: 'متداخل ومختصر' },
  { id: 'calligraphic', label: 'خط عربي فاخر' },
];

const INK_SWATCHES = [
  { hex: '#1e3a8a', label: 'أزرق حبر' },
  { hex: '#1e1b4b', label: 'كحلي رسمي' },
  { hex: '#0f172a', label: 'أسود' },
  { hex: '#065f46', label: 'زمردي' },
];

const PEN_TYPES: { id: SignaturePenType; label: string }[] = [
  { id: 'qalam', label: 'قلم خط عربي' },
  { id: 'fountain', label: 'حبر سائل' },
  { id: 'ballpoint', label: 'قلم جاف' },
];

function SignatureCanvasPreview({
  style,
  name,
  color,
  penType,
  strokeWeight,
  includeFlourish,
  extraTiltDeg,
  variationSeed,
  fontsVersion,
  highDpi = false,
  className = '',
}: {
  style: SignatureStyleDef;
  name: string;
  color: string;
  penType: SignaturePenType;
  strokeWeight: number;
  includeFlourish: boolean;
  extraTiltDeg: number;
  variationSeed: number;
  fontsVersion: number;
  highDpi?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    renderSignatureToCanvas(
      canvas,
      {
        name,
        style,
        color,
        penType,
        strokeWeight,
        includeFlourish,
        extraTiltDeg,
        variationSeed,
      },
      highDpi ? 2 : 1.25
    );
  }, [
    style,
    name,
    color,
    penType,
    strokeWeight,
    includeFlourish,
    extraTiltDeg,
    variationSeed,
    fontsVersion,
    highDpi,
  ]);

  return <canvas ref={ref} className={`block w-full h-full ${className}`} aria-hidden="true" />;
}

export function SignatureStudioPanel({
  name,
  onNameChange,
  selectedStyleId,
  onSelectStyleId,
  color,
  onColorChange,
  penType,
  onPenTypeChange,
  strokeWeight,
  onStrokeWeightChange,
  includeFlourish,
  onIncludeFlourishChange,
  extraTiltDeg,
  onExtraTiltDegChange,
  variationSeed,
  onShuffle,
}: SignatureStudioPanelProps) {
  const [category, setCategory] = useState<HandwrittenCategory>('all');
  const [debouncedName, setDebouncedName] = useState(name);
  const [fontsVersion, setFontsVersion] = useState(0);

  // Debounce heavy canvas redraws while typing smoothly on mobile keyboards
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedName(name), 90);
    return () => window.clearTimeout(timer);
  }, [name]);

  // Ensure handwritten Google Fonts are loaded so every letter uses true calligraphy glyphs
  useEffect(() => {
    let active = true;
    ensureSignatureFontsLoaded(debouncedName).then(() => {
      if (active) setFontsVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [debouncedName]);

  const activeStyle = useMemo(
    () => SIGNATURE_STYLE_DEFS.find((s) => s.id === selectedStyleId) ?? SIGNATURE_STYLE_DEFS[0],
    [selectedStyleId]
  );

  const visibleStyles = useMemo(
    () =>
      category === 'all'
        ? SIGNATURE_STYLE_DEFS
        : SIGNATURE_STYLE_DEFS.filter((s) => s.category === category),
    [category]
  );

  return (
    <div className="space-y-3">
      {/* Name Input + Quick Shuffle */}
      <div className="p-3 rounded-xl bg-[#f0fdfa] dark:bg-[#0d2221] border border-[#ccfbf1] dark:border-[#1e4a47] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-extrabold text-[#0f766e] dark:text-[#2dd4bf] inline-flex items-center gap-1.5">
            <PenTool className="w-3.5 h-3.5" />
            <span>اكتب اسمك ليُصنع منه توقيع حقيقي بخط يد متصل</span>
          </label>
          <button
            type="button"
            onClick={onShuffle}
            className="inline-flex items-center gap-1.5 min-h-[30px] px-2.5 rounded-lg bg-white dark:bg-slate-800 border border-[#0f766e]/40 text-[11.5px] font-bold text-[#0f766e] dark:text-[#2dd4bf] cursor-pointer whitespace-nowrap shrink-0 hover:bg-[#ccfbf1]/40 transition-colors"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>تنويع الخط ({variationSeed + 1})</span>
          </button>
        </div>
        <input
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="مثال: أحمد علي أو حاتم أو Ahmed Ali"
          className="nova-input font-bold text-base bg-white dark:bg-slate-900"
        />
      </div>

      {/* Crisp White Paper Hero Preview of the Selected Signature */}
      <div className="rounded-xl border-2 border-[#0f766e]/35 bg-white p-2.5 shadow-sm space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-bold text-slate-500 inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#0f766e]" />
            معاينة التوقيع المختار: <strong className="text-[#0f766e]">{activeStyle.label}</strong>
          </span>
          <span className="text-[10.5px] font-semibold text-slate-400">
            مطابق 100% للنسخة المضافة للملف
          </span>
        </div>
        <div className="relative w-full h-[126px] sm:h-[144px] rounded-lg bg-white border border-dashed border-slate-200 overflow-hidden">
          <SignatureCanvasPreview
            style={activeStyle}
            name={debouncedName}
            color={color}
            penType={penType}
            strokeWeight={strokeWeight}
            includeFlourish={includeFlourish}
            extraTiltDeg={extraTiltDeg}
            variationSeed={variationSeed}
            fontsVersion={fontsVersion}
            highDpi
          />
        </div>
      </div>

      {/* Pen, Ink, Slant & Flourish Controls */}
      <div className="flex flex-col gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {/* Category Chips */}
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`min-h-[32px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                category === cat.id
                  ? 'bg-[#0f766e] text-white'
                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#0f766e]/50'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Ink & Pen Type Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">الحبر:</span>
            {INK_SWATCHES.map((ink) => (
              <button
                key={ink.hex}
                type="button"
                onClick={() => onColorChange(ink.hex)}
                title={ink.label}
                aria-label={ink.label}
                className={`w-6 h-6 rounded-full cursor-pointer border-2 transition-transform ${
                  color.toLowerCase() === ink.hex
                    ? 'border-[#0f766e] scale-110'
                    : 'border-white dark:border-slate-700'
                }`}
                style={{ backgroundColor: ink.hex }}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => onColorChange(e.target.value)}
              aria-label="لون حبر مخصص"
              className="w-7 h-7 rounded cursor-pointer border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {PEN_TYPES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onPenTypeChange(p.id)}
                className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                  penType === p.id
                    ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Slant, Weight & Connected Strokes Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-2 min-w-[165px]">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
              ميل التوقيع ({extraTiltDeg > 0 ? `+${extraTiltDeg}` : extraTiltDeg}°)
            </span>
            <input
              type="range"
              min={-12}
              max={10}
              step={1}
              value={extraTiltDeg}
              onChange={(e) => onExtraTiltDegChange(Number(e.target.value))}
              className="w-24 accent-[#0f766e]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={includeFlourish}
                onChange={(e) => onIncludeFlourishChange(e.target.checked)}
                className="accent-[#0f766e]"
              />
              <span>تمديد الحروف والانحناءات</span>
            </label>
            {includeFlourish && (
              <div className="flex items-center gap-1">
                {[
                  { w: 1.9, label: 'رفيع' },
                  { w: 2.6, label: 'متوسط' },
                  { w: 3.4, label: 'عريض' },
                ].map((st) => (
                  <button
                    key={st.w}
                    type="button"
                    onClick={() => onStrokeWeightChange(st.w)}
                    className={`min-h-[26px] px-2 rounded-md text-[11px] font-bold cursor-pointer ${
                      strokeWeight === st.w
                        ? 'bg-[#0f766e] text-white'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Canvas Gallery of All 16 Name-Born Signatures */}
      <div className="max-h-[440px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
        {visibleStyles.map((style) => {
          const isSelected = selectedStyleId === style.id;
          return (
            <button
              key={style.id}
              type="button"
              onClick={() => onSelectStyleId(style.id)}
              className={`p-2 rounded-xl bg-white border-2 transition-all cursor-pointer flex flex-col items-center gap-1 ${
                isSelected
                  ? 'border-[#0f766e] shadow-sm'
                  : 'border-slate-200 hover:border-slate-400'
              }`}
            >
              <div className="w-full h-[94px] overflow-hidden">
                <SignatureCanvasPreview
                  style={style}
                  name={debouncedName}
                  color={color}
                  penType={penType}
                  strokeWeight={strokeWeight}
                  includeFlourish={includeFlourish}
                  extraTiltDeg={extraTiltDeg}
                  variationSeed={variationSeed}
                  fontsVersion={fontsVersion}
                />
              </div>
              <span
                className={`text-[10.5px] font-bold truncate w-full text-center ${
                  isSelected ? 'text-[#0f766e]' : 'text-slate-600'
                }`}
              >
                {style.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
