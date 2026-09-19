import { Navigate, Route, HashRouter as Router, Routes, useLocation } from 'react-router-dom';
import { useBootstrap, useSettings } from '@/store/hooks';
import BottomNav from '@/components/BottomNav';
import ReminderWatcher from '@/components/ReminderWatcher';
import StartupSkeleton from '@/components/StartupSkeleton';
import TodayTaskModal from '@/components/TodayTaskModal';
import Onboarding from '@/pages/Onboarding';
import Home from '@/pages/Home';
import Plan from '@/pages/Plan';
import Progress from '@/pages/Progress';
import Quiz from '@/pages/Quiz';
import Settings from '@/pages/Settings';
import Mine from '@/pages/Mine';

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
