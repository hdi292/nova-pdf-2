import { useLanguage } from '@/src/contexts/LanguageContext';

export function PageSelector({
  totalPages,
  fromPage,
  toPage,
  specific,
  onFromChange,
  onToChange,
  onSpecificChange,
  label,
}: {
  totalPages: number;
  fromPage: number;
  toPage: number;
  specific: string;
  onFromChange: (v: number) => void;
  onToChange: (v: number) => void;
  onSpecificChange: (v: string) => void;
  label?: string;
}) {
  const { x } = useLanguage();
  const options = Array.from({ length: Math.max(1, totalPages) }, (_, i) => i + 1);

  return (
    <div className="space-y-3">
      <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
        {label ?? x.selectPages}{' '}
        <span className="text-slate-500 font-normal tabular-nums">
          ({x.totalPages}: {totalPages})
        </span>
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
            {x.fromPage}
          </label>
          <select
            className="nova-input tabular-nums"
            value={fromPage}
            onChange={(e) => onFromChange(Number(e.target.value))}
          >
            {options.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
            {x.toPage}
          </label>
          <select
            className="nova-input tabular-nums"
            value={toPage}
            onChange={(e) => onToChange(Number(e.target.value))}
          >
            {options.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
            {x.specificPages}
          </label>
          <input
            type="text"
            dir="ltr"
            placeholder="1,3,5"
            value={specific}
            onChange={(e) => onSpecificChange(e.target.value)}
            className="nova-input text-left tabular-nums"
          />
        </div>
      </div>
    </div>
  );
}
