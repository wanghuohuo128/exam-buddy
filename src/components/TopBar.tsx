import type { ReactNode } from 'react';

/**
 * 顶部标题栏。
 * 左：标题；右：可选操作区。带 iOS 安全区适配。
 */

export interface TopBarProps {
  title: string;
  subtitle?: string;
  right?: ReactNode;
}

export default function TopBar({ title, subtitle, right }: TopBarProps): JSX.Element {
  return (
    <header className="safe-top sticky top-0 z-20 border-b border-line bg-cream/95 backdrop-blur">
      <div className="flex items-center justify-between px-4 py-3">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold text-cocoa">{title}</h1>
          {subtitle ? <p className="mt-0.5 truncate text-xs text-cocoa-muted">{subtitle}</p> : null}
        </div>
        {right ? <div className="ml-3 flex shrink-0 items-center gap-2">{right}</div> : null}
      </div>
    </header>
  );
}
