/** 数值卡片：进度页 / 计划页的指标展示。 */
export interface StatCardProps {
  label: string;
  value: string;
  hint?: string;
  accent?: boolean;
}

export default function StatCard({ label, value, hint, accent = false }: StatCardProps): JSX.Element {
  return (
    <div className={`card p-3 ${accent ? 'border-apricot-soft bg-apricot-light' : ''}`}>
      <p className="text-xs text-cocoa-muted">{label}</p>
      <p className="mt-1 text-lg font-semibold text-cocoa">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-cocoa-muted">{hint}</p> : null}
    </div>
  );
}

/** 一行式指标（紧凑列表用） */
export function StatRow({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="flex items-center justify-between border-b border-line py-2 last:border-0">
      <span className="text-sm text-cocoa-soft">{label}</span>
      <span className="text-sm font-medium text-cocoa">{value}</span>
    </div>
  );
}
