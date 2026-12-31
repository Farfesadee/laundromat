/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#041536',
        paper: '#f1f5fe',
        line: '#d9e5fd',
        muted: '#3a4a68',
        accent: {
          DEFAULT: '#004fce',
          dark: '#00338a',
          soft: '#eef4ff',
        },
        brass: '#ff7111',
        sky: '#08a4f8',
        lavender: '#d9e5fd',
        slate: '#3a4a68',
        brand: {
          navy: '#041536',
          deep: '#00338a',
          main: '#004fce',
          accent: '#004fce',
          mint: '#d9e5fd',
          orange: '#ff7111',
          aqua: '#08a4f8',
        },
      },
      fontFamily: {
        sans: ['var(--font-body)', 'Poppins', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
        display: ['var(--font-body)', 'Poppins', 'Segoe UI', 'Roboto', 'Arial', 'sans-serif'],
      },
      maxWidth: {
        '8xl': '88rem',
      },
    },
  },
  plugins: [],
};
