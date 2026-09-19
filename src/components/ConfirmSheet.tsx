import { COMMON } from '@/copy/strings';

/** 底部确认弹层。用于「今天先跳过」「重新排」等需要二次确认的动作。 */
export interface ConfirmSheetProps {
  open: boolean;
  title: string;
  body?: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmSheet({
  open,
  title,
  body,
  confirmText = COMMON.confirm,
  cancelText = COMMON.cancel,
  onConfirm,
  onCancel,
}: ConfirmSheetProps): JSX.Element {
  if (!open) {
    return <></>;
  }
  return (
    <div className="fixed inset-0 z-40 flex items-end">
      <button
        type="button"
        aria-label={COMMON.cancel}
        className="absolute inset-0 bg-cocoa/30 animate-fade-in"
        onClick={onCancel}
      />
      <div className="relative w-full rounded-t-card bg-paper p-4 shadow-pop animate-slide-up">
        <h3 className="text-base font-semibold text-cocoa">{title}</h3>
        {body ? <p className="muted mt-2 leading-relaxed">{body}</p> : null}
        <div className="mt-4 flex gap-2">
          <button type="button" className="btn-quiet flex-1" onClick={onCancel}>
            {cancelText}
          </button>
          <button type="button" className="btn-primary flex-1" onClick={onConfirm}>
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
