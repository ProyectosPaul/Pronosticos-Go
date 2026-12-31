/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        black: "#000000",
        graphite: "#1a1a1a",
        graphite_light: "#262626",
        graphite_border: "#333333",
        white: "#ffffff",
        neon: {
          green: "#00ff41",
          green_dim: "#00cc33",
        },
        gold: {
          DEFAULT: "#d4af37",
          light: "#e6c262",
          dark: "#b8952c",
        },
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["Courier New", "monospace"],
      },
      borderRadius: {
        DEFAULT: "6px",
        lg: "8px",
        xl: "12px",
      },
      boxShadow: {
        neon: "0 0 15px rgba(0, 255, 65, 0.35)",
        neon_gold: "0 0 15px rgba(212, 175, 55, 0.35)",
      },
      animation: {
        "pulse-neon": "pulse-neon 2s infinite",
        "fade-in": "fadeIn 0.5s ease-out",
        "slide-up": "slideUp 0.4s ease-out",
      },
      keyframes: {
        "pulse-neon": {
          "0%, 100%": { opacity: "1", boxShadow: "0 0 15px rgba(0, 255, 65, 0.35)" },
          "50%": { opacity: "0.8", boxShadow: "0 0 25px rgba(0, 255, 65, 0.6)" },
        },
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        slideUp: {
          "0%": { opacity: "0", transform: "translateY(20px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
    },
  },
  plugins: [],
};
