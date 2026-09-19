/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        /* 暖色主题：米白底 + 暖橙主色 + 深棕文字 */
        cream: '#FFFBF5',
        paper: '#FFFFFF',
        apricot: {
          DEFAULT: '#F59E5B',
          soft: '#FDE7CE',
          light: '#FEF1E2',
          deep: '#E0863F',
        },
        cocoa: {
          DEFAULT: '#4A3B32',
          soft: '#6E5B4F',
          muted: '#8A7B72',
        },
        line: '#EADFD3',
        mist: '#EDE9E4',
        /* 完成态用暖绿/暖橙；未完成一律中性灰，禁止红色 */
        sage: {
          DEFAULT: '#8FA98A',
          soft: '#DDE7DB',
        },
        heat: {
          0: '#EDE9E4',
          1: '#FAE3CE',
          2: '#F7CDA4',
          3: '#F2B47A',
          4: '#EA8F4C',
        },
        /* DECISIONS D9：结账轻量日 —— 独立的浅蓝灰，与「没学」的灰色区分开 */
        lightday: {
          DEFAULT: '#9FB6C4',
          soft: '#E9F0F4',
        },
        /* DECISIONS D10：法定节假日 —— 金色，表示「黄金复习期」 */
        holiday: {
          DEFAULT: '#D9B45B',
          soft: '#FBF2DA',
        },
        /* DECISIONS D11：抢跑 —— 比假期金更亮的橙金，用作角标与徽标 */
        ahead: {
          DEFAULT: '#C99A3F',
          soft: '#F7EAD0',
        },
      },
      borderRadius: {
        card: '16px',
        pill: '999px',
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"PingFang SC"',
          '"Microsoft YaHei"',
          '"Helvetica Neue"',
          'Arial',
          'sans-serif',
        ],
      },
      boxShadow: {
        card: '0 2px 12px rgba(74, 59, 50, 0.06)',
        pop: '0 -8px 32px rgba(74, 59, 50, 0.12)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-up': {
          '0%': { transform: 'translateY(100%)' },
          '100%': { transform: 'translateY(0)' },
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
      animation: {
        'fade-up': 'fade-up 300ms ease-out both',
        'slide-up': 'slide-up 300ms ease-out both',
        'fade-in': 'fade-in 300ms ease-out both',
      },
    },
  },
  plugins: [],
};
