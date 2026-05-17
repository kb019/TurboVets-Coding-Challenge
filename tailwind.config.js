/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./apps/dashboard/src/**/*.{html,ts}'],
  theme: {
    extend: {
      colors: {
        ink: '#0f172a',
        ember: '#ea580c',
        sand: '#f8f3e8',
        pine: '#14532d',
      },
      fontFamily: {
        display: ['Georgia', 'serif'],
        body: ['Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        card: '0 18px 50px rgba(15, 23, 42, 0.12)',
      },
    },
  },
  plugins: [],
};

