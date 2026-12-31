/** @type {import('tailwindcss').Config} */
module.exports = {
  // mode: 'jit',
  purge: ['./public/index.html', './src/**/*.{vue,js,jsx,ts,tsx}'],
  prefix: 'tw-',
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        canvas: 'var(--as-bg)',
        background: 'var(--as-background)',
        foreground: 'var(--as-foreground)',
        card: {
          DEFAULT: 'var(--as-card)',
          foreground: 'var(--as-card-foreground)',
        },
        popover: {
          DEFAULT: 'var(--as-popover)',
          foreground: 'var(--as-popover-foreground)',
        },
        primary: {
          DEFAULT: 'var(--as-primary)',
          foreground: 'var(--as-primary-foreground)',
        },
        secondary: {
          DEFAULT: 'var(--as-secondary)',
          foreground: 'var(--as-secondary-foreground)',
        },
        muted: {
          DEFAULT: 'var(--as-muted)',
          foreground: 'var(--as-muted-foreground)',
        },
        accent: {
          DEFAULT: 'var(--as-accent)',
          foreground: 'var(--as-accent-foreground)',
        },
        destructive: 'var(--as-destructive)',
        border: 'var(--as-border)',
        input: 'var(--as-input)',
        ring: 'var(--as-ring)',
        'chart-1': 'var(--as-chart-1)',
        'chart-2': 'var(--as-chart-2)',
        'chart-3': 'var(--as-chart-3)',
        'chart-4': 'var(--as-chart-4)',
        'chart-5': 'var(--as-chart-5)',
        sidebar: {
          DEFAULT: 'var(--as-sidebar)',
          foreground: 'var(--as-sidebar-foreground)',
          primary: {
            DEFAULT: 'var(--as-sidebar-primary)',
            foreground: 'var(--as-sidebar-primary-foreground)',
          },
          accent: {
            DEFAULT: 'var(--as-sidebar-accent)',
            foreground: 'var(--as-sidebar-accent-foreground)',
          },
          border: 'var(--as-sidebar-border)',
          ring: 'var(--as-sidebar-ring)',
        },
        'text-secondary': 'var(--as-text-secondary)',
        'text-tertiary': 'var(--as-text-tertiary)',
        'text-data': 'var(--as-text-data)',
        'surface-muted': 'var(--as-surface-muted)',
        'row-hover': 'var(--as-row-hover)',
        // v2 默认的 green / red 只到 900，补 950 供深色模式状态色使用
        green: {
          950: '#052e16',
        },
        red: {
          950: '#450a0a',
        },
        // v2 默认调色板没有 amber / emerald（含 950 色阶），补齐供状态色使用
        amber: {
          50: '#fffbeb',
          100: '#fef3c7',
          200: '#fde68a',
          300: '#fcd34d',
          400: '#fbbf24',
          500: '#f59e0b',
          600: '#d97706',
          700: '#b45309',
          800: '#92400e',
          900: '#78350f',
          950: '#451a03',
        },
        emerald: {
          50: '#ecfdf5',
          100: '#d1fae5',
          200: '#a7f3d0',
          300: '#6ee7b7',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857',
          800: '#065f46',
          900: '#064e3b',
          950: '#022c22',
        },
      },
      // v2 默认只有 maxHeight 接了 spacing 数字刻度；补齐 minWidth / minHeight / maxWidth，
      // 让 tw-min-w-5、tw-min-h-4、tw-max-w-64 等数字类名可用（与 v3.4 动态刻度行为对齐）
      minWidth: (theme) => theme('spacing'),
      minHeight: (theme) => theme('spacing'),
      maxWidth: (theme) => theme('spacing'),
      width: {
        fit: 'fit-content',
      },
      fontFamily: {
        sans: ['"Geist Variable"', 'sans-serif'],
        heading: ['"Geist Variable"', 'sans-serif'],
        mono: ['"Geist Mono Variable"', 'ui-monospace', 'monospace'],
      },
      spacing: {
        'menu-item': 'calc(var(--as-radius) * 0.625)',
      },
      borderRadius: {
        sm: 'calc(var(--as-radius) * 0.6)',
        md: 'calc(var(--as-radius) * 0.8)',
        lg: 'var(--as-radius)',
        xl: 'calc(var(--as-radius) * 1.4)',
        '2xl': 'calc(var(--as-radius) * 1.8)',
        '3xl': 'calc(var(--as-radius) * 2.2)',
        '4xl': 'calc(var(--as-radius) * 2.6)',
      },
      boxShadow: {
        panel: 'var(--as-panel-shadow)',
        tab: 'var(--as-tab-shadow)',
      },
    },
  },
  // v2 有 disabled / focus-visible 变体但默认未对这些工具类开启，按需启用
  variants: {
    extend: {
      opacity: ['disabled'],
      pointerEvents: ['disabled'],
      backgroundColor: ['disabled'],
      borderColor: ['focus-visible'],
      ringWidth: ['focus-visible'],
    },
  },
  plugins: [
    // Tailwind 2 未内置 line-clamp，补上常用的 1–6 行截断（类名同样带 tw- 前缀）
    function ({ addUtilities }) {
      const utilities = {};
      for (let lines = 1; lines <= 6; lines++) {
        utilities[`.line-clamp-${lines}`] = {
          display: '-webkit-box',
          '-webkit-box-orient': 'vertical',
          '-webkit-line-clamp': String(lines),
          overflow: 'hidden',
        };
      }
      addUtilities(utilities);
    },
  ],
};
