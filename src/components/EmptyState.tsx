import { COMMON } from '@/copy/strings';

/** 空状态占位。文案中性温和，不给压力。 */
export default function EmptyState({
  text = COMMON.none,
  hint,
  action,
}: {
  text?: string;
  hint?: string;
  action?: JSX.Element;
}): JSX.Element {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-10 text-center">
      <div className="h-12 w-12 rounded-pill bg-apricot-light" />
      <p className="text-sm font-medium text-cocoa">{text}</p>
      {hint ? <p className="muted">{hint}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
