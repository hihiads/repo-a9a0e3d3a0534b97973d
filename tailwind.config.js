/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "./Transitly Hzpp/src/**/*.tsx",
  ],
  theme: {
    extend: {
      colors: {
        primary: '#1e40af',
        accent: '#3b82f6',
      },
    },
  },
  plugins: [],
}
