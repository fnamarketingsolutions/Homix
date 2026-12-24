/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        brand: { orange: "#f97316", ink: "#252321", cream: "#fffaf6" },
      },
    },
  },
  plugins: [],
};
