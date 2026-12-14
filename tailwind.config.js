/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#070a13',
          900: '#0b0f1c',
          850: '#0e1322',
          800: '#121828',
          700: '#1a2238',
          600: '#27324f',
          500: '#3a4a6e',
        },
        vault: {
          50: 'rgb(var(--ac200) / <alpha-value>)',
          100: 'rgb(var(--ac200) / <alpha-value>)',
          200: 'rgb(var(--ac200) / <alpha-value>)',
          300: 'rgb(var(--ac300) / <alpha-value>)',
          400: 'rgb(var(--ac400) / <alpha-value>)',
          500: 'rgb(var(--ac500) / <alpha-value>)',
          600: 'rgb(var(--ac600) / <alpha-value>)',
          700: 'rgb(var(--ac700) / <alpha-value>)',
        },
        mint: '#34d399',
        // ВАЖНО: rose и amber НЕ переопределять — стандартные палитры Tailwind
        // нужны целиком (bg-rose-500/90, border-rose-500/25, text-amber-300 и т.д.).
        // Раньше здесь стояло rose: '#fb7185' и amber: '#fbbf24', и из-за этого
        // все классы с оттенками не генерировались — кнопки «Удалить» и плашки
        // ошибок становились прозрачными с белым текстом.
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(99,102,241,.35), 0 8px 32px -8px rgba(99,102,241,.55)',
        soft: '0 18px 50px -12px rgba(3,6,17,.6)',
      },
      keyframes: {
        'fade-slide': {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-400px 0' },
          '100%': { backgroundPosition: '400px 0' },
        },
      },
      animation: {
        'fade-slide': 'fade-slide .35s ease both',
        shimmer: 'shimmer 1.4s linear infinite',
      },
    },
  },
  plugins: [],
}
