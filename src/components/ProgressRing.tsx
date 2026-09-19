import { COMMON } from '@/copy/strings';

/** 环形进度（SVG）。未完成部分用中性灰，不使用红色。 */
export interface ProgressRingProps {
  value: number;
  total: number;
  size?: number;
  stroke?: number;
  centerLabel?: string;
  subLabel?: string;
}

export default function ProgressRing({
  value,
  total,
  size = 132,
  stroke = 12,
  centerLabel,
  subLabel,
}: ProgressRingProps): JSX.Element {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const rate = total > 0 ? Math.max(0, Math.min(1, value / total)) : 0;
  const offset = circumference * (1 - rate);

  return (
    <div className="flex flex-col items-center gap-1">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={subLabel ?? ''}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#EDE9E4"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#F59E5B"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text
          x="50%"
          y="48%"
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={size * 0.18}
          fontWeight={600}
          fill="#4A3B32"
        >
          {centerLabel ?? `${Math.round(rate * 100)}%`}
        </text>
        {subLabel ? (
          <text
            x="50%"
            y="66%"
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={size * 0.11}
            fill="#8A7B72"
          >
            {subLabel}
          </text>
        ) : null}
      </svg>
      <span className="sr-only">{`${value} / ${total} ${COMMON.hoursUnit}`}</span>
    </div>
  );
}
