import { useEffect } from 'react';

/** 轻提示。2.4 秒后自动消失。 */
export interface ToastProps {
  message: string | null;
  onClose: () => void;
  durationMs?: number;
}

export default function Toast({ message, onClose, durationMs = 2400 }: ToastProps): JSX.Element {
  useEffect(() => {
    if (!message) {
      return;
    }
    const timer = window.setTimeout(onClose, durationMs);
    return () => window.clearTimeout(timer);
  }, [message, durationMs, onClose]);

  if (!message) {
    return <></>;
  }
  return (
    <div className="pointer-events-none fixed bottom-24 left-0 right-0 z-50 flex justify-center px-6">
      <div className="rounded-pill bg-cocoa/90 px-4 py-2 text-sm text-cream shadow-pop animate-fade-up">
        {message}
      </div>
    </div>
  );
}
