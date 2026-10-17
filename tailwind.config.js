/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        // Taken from the SAREE3 logo: black ground, silver lettering, orange "3" and scooter.
        brand: {
          DEFAULT: '#F86205', // the orange of the "3" and the scooter
          dark: '#D24F00',
          light: '#FFE7D6',
          ink: '#A94000',   // the accent as text on a light surface (6.1:1 on white)
        },
        navy: {
          DEFAULT: '#161616', // near-black: text, dark screens (the key names stay "navy" so no class changes)
          deep: '#0A0A0A',
          soft: '#3A3A3A',
        },
        cream: '#F5F5F5',
        success: '#1F9D55',
        danger: '#D64545',
      },
      fontFamily: {
        sans: ['System'],
      },
    },
  },
  plugins: [],
};
