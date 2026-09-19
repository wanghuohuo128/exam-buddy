import { NavLink } from 'react-router-dom';
import { NAV } from '@/copy/strings';

/** 底部四宫格导航：今日 / 计划 / 进度 / 我的 */
const TABS: { to: string; label: string }[] = [
  { to: '/', label: NAV.today },
  { to: '/plan', label: NAV.plan },
  { to: '/progress', label: NAV.progress },
  { to: '/mine', label: NAV.mine },
];

export default function BottomNav(): JSX.Element {
  return (
    <nav className="safe-bottom fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-paper">
      <ul className="mx-auto flex max-w-md items-stretch">
        {TABS.map((tab) => (
          <li key={tab.to} className="flex-1">
            <NavLink
              to={tab.to}
              end={tab.to === '/'}
              className={({ isActive }) =>
                `flex h-14 items-center justify-center text-sm transition-colors ${
                  isActive ? 'font-semibold text-apricot-deep' : 'text-cocoa-muted'
                }`
              }
            >
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
