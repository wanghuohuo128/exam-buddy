import { Suspense, lazy } from 'react';
import { Navigate, Route, HashRouter as Router, Routes, useLocation } from 'react-router-dom';
import { useBootstrap, useSettings } from '@/store/hooks';
import BottomNav from '@/components/BottomNav';
import ReminderWatcher from '@/components/ReminderWatcher';
import StartupSkeleton from '@/components/StartupSkeleton';
import TodayTaskModal from '@/components/TodayTaskModal';
import Onboarding from '@/pages/Onboarding';

/**
 * 页面级代码分割（ARCH 9.4 首屏预算）。
 *
 * 今日页与引导页**保持同步加载**（它们是首屏入口，晚一步下载就白屏）；
 * 其余页面按访问才下载 —— 自测页带着整个题库、设置页带着备份/日历逻辑，都是重块。
 * Suspense 的 fallback 复用启动骨架：镜像存在时视觉上无缝，不存在时退回加载文案。
 */
const Home = lazy(() => import('@/pages/Home'));
const Plan = lazy(() => import('@/pages/Plan'));
const Progress = lazy(() => import('@/pages/Progress'));
const Quiz = lazy(() => import('@/pages/Quiz'));
const Settings = lazy(() => import('@/pages/Settings'));
const Mine = lazy(() => import('@/pages/Mine'));

/** 底部导航只在四个主 tab 显示，子页面（设置 / 自测 / 引导）隐藏。 */
const TAB_PATHS = new Set(['/', '/plan', '/progress', '/mine']);

function Shell(): JSX.Element {
  const location = useLocation();
  const { ready } = useBootstrap();
  const settings = useSettings();

  if (!ready) {
    /* 启动期间用 localStorage 镜像渲染骨架，避免白屏（镜像不可用时自动退回加载文案） */
    return <StartupSkeleton />;
  }

  const needOnboarding = !settings?.onboardingDone && location.pathname !== '/onboarding';

  return (
    <div className="min-h-full bg-cream">
      <Suspense fallback={<StartupSkeleton />}>
        <Routes>
          <Route
            path="/"
            element={needOnboarding ? <Navigate to="/onboarding" replace /> : <Home />}
          />
          <Route
            path="/plan"
            element={needOnboarding ? <Navigate to="/onboarding" replace /> : <Plan />}
          />
          <Route
            path="/progress"
            element={needOnboarding ? <Navigate to="/onboarding" replace /> : <Progress />}
          />
          <Route
            path="/mine"
            element={needOnboarding ? <Navigate to="/onboarding" replace /> : <Mine />}
          />
          <Route path="/quiz" element={<Quiz />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      {TAB_PATHS.has(location.pathname) && !needOnboarding ? <BottomNav /> : null}
    </div>
  );
}

export default function App(): JSX.Element {
  return (
    <Router>
      <div className="min-h-full pb-16">
        <Shell />
        {/* L1 提醒调度 + L0 今日任务卡（都不渲染可见内容，见各自组件注释） */}
        <ReminderWatcher />
        <TodayTaskModal />
      </div>
    </Router>
  );
}
