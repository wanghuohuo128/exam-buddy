import { useNavigate } from 'react-router-dom';
import { HOME } from '@/copy/strings';
import { idleDaySuggestions, type IdleSuggestion } from '@/domain/idle-day';

/**
 * 「计划内自主复习日」卡片（决策 B）。
 *
 * 当天有日计划、不是休息日、但排课量为 0 时渲染 —— 明确告诉用户
 * 「这是计划里留给你的自主复习时间，不是漏排」，并给出三条轻量建议。
 *
 * 语气沿用项目一贯的温和风格：不施压、不说教、不暗示「欠账」。
 *
 * 方案②：建议只列 App 现成能承接的事。`onPullAhead` **可选** ——
 * 没传时自动过滤掉 `kind: 'pull-ahead'` 那一条，不渲染无法点击的按钮。
 */
export default function IdleDayCard({
  onPullAhead,
}: {
  onPullAhead?: () => void;
}): JSX.Element {
  const navigate = useNavigate();
  const suggestions: IdleSuggestion[] = idleDaySuggestions().filter(
    (item) => item.kind !== 'pull-ahead' || Boolean(onPullAhead),
  );

  return (
    <section className="card p-4">
      <h3 className="section-title">{HOME.idleDayTitle}</h3>
      <p className="muted mt-1">{HOME.idleDayHint}</p>

      <ul className="mt-3 space-y-2">
        {suggestions.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-cocoa">{item.title}</p>
              <p className="muted">{item.hint}</p>
            </div>
            <button
              type="button"
              className="btn-quiet shrink-0"
              onClick={() => (item.kind === 'route' ? navigate(item.route) : onPullAhead?.())}
            >
              {HOME.idleDayGo}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
