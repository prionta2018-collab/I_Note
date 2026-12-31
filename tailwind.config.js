/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        paper: {
          50: '#FCFBF8',
          100: '#F6F4EE',
          200: '#ECE8DD',
          300: '#DFD8C8',
          cream: '#FAF5E8',
        },
        ink: {
          DEFAULT: '#181B22',
          muted: '#5D6472',
          subtle: '#8B92A0',
        },
        studio: {
          accent: '#2F5AF0',
          'accent-hover': '#2449CC',
          'accent-soft': '#EBF0FF',
          dark: '#0F1116',
          surface: '#171A22',
          elevated: '#1F232E',
        },
        rt: {
          accent: '#2F5AF0',
          'accent-dark': '#6B8DFF',
          navy: '#181B22',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"Inter"',
          'system-ui',
          'sans-serif',
        ],
        serif: ['"New York"', 'Georgia', '"Times New Roman"', 'serif'],
        hand: ['"Noteworthy"', '"Bradley Hand"', '"Caveat"', 'cursive'],
        mono: ['"SF Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      opacity: {
        3: '0.03',
        4: '0.04',
        6: '0.06',
        8: '0.08',
        12: '0.12',
        18: '0.18',
        68: '0.68',
        72: '0.72',
        96: '0.96',
      },
      boxShadow: {
        toolbar: '0 8px 32px rgba(15, 20, 35, 0.12), 0 1px 2px rgba(15, 20, 35, 0.08)',
        paper: '0 10px 40px rgba(15, 20, 35, 0.10), 0 2px 6px rgba(15, 20, 35, 0.05)',
        popover: '0 14px 40px rgba(10, 12, 20, 0.34), 0 2px 8px rgba(10, 12, 20, 0.18)',
      },
    },
  },
  plugins: [],
};
