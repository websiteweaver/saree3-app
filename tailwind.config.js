/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        // Taken from the SAREE3 logo: black ground, silver lettering, orange "3" and scooter.
        brand: {
          DEFAULT: '#F86205', // the orange of the "3" and the scooter
          dark: '#D24F00',
          light: 'rgb(var(--c-brand-light) / <alpha-value>)',
          ink: '#A94000',   // the accent as text on a light surface (6.1:1 on white)
        },
        navy: {
          DEFAULT: '#161616', // near-black: text, dark screens (the key names stay "navy" so no class changes)
          deep: '#0A0A0A',
          soft: '#3A3A3A',
        },
        // Page background; dark in dark mode. Colours written as rgb(var(--c-…)) switch with
        // the light/dark setting (values in src/providers/AppearanceProvider.tsx).
        cream: 'rgb(var(--c-cream) / <alpha-value>)',
        // Real white for see-through overlays on dark screens (bg-glass/10); bg-white is a card.
        glass: '#FFFFFF',
        success: '#1F9D55',
        danger: '#D64545',
      },
      // Same names, but they follow dark mode. Only these uses change: text-navy-deep stays
      // dark (it sits on orange buttons), text-white stays white.
      backgroundColor: {
        white: 'rgb(var(--c-surface) / <alpha-value>)',
        navy: { DEFAULT: 'rgb(var(--c-navy-bg) / <alpha-value>)' },
      },
      textColor: {
        navy: { DEFAULT: 'rgb(var(--c-text) / <alpha-value>)', soft: 'rgb(var(--c-text-soft) / <alpha-value>)' },
        brand: { ink: 'rgb(var(--c-brand-ink) / <alpha-value>)' },
        gray: {
          400: 'rgb(var(--c-gray-400) / <alpha-value>)',
          500: 'rgb(var(--c-gray-500) / <alpha-value>)',
          600: 'rgb(var(--c-gray-600) / <alpha-value>)',
        },
      },
      borderColor: {
        navy: { DEFAULT: 'rgb(var(--c-line) / <alpha-value>)' },
        gray: { 200: 'rgb(var(--c-gray-200) / <alpha-value>)' },
      },
      fontFamily: {
        sans: ['System'],
      },
    },
  },
  plugins: [],
};
