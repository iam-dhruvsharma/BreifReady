/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        yellow: {
          DEFAULT: '#ffe17c',
        },
        charcoal: '#171e19',
        sage: '#b7c6c2',
        darkgray: '#272727',
        surface: '#f4f4f5',
        'mac-red': '#ff5f57',
        'mac-yellow': '#febc2e',
        'mac-green': '#28c840',
      },
      fontFamily: {
        heading: ['"Cabinet Grotesk"', 'system-ui', '-apple-system', 'sans-serif'],
        sans: ['"Satoshi"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        brutal: '4px 4px 0 #000000',
        'brutal-lg': '8px 8px 0 #000000',
        'brutal-xl': '12px 12px 0 #000000',
      },
      borderRadius: {
        brutal: '0.75rem',
      },
      letterSpacing: {
        tightest: '-0.04em',
        tighter: '-0.03em',
      },
    },
  },
  plugins: [],
};
