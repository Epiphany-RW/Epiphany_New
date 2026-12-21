import type { Config } from "tailwindcss";
import defaultTheme from "tailwindcss/defaultTheme";
import animate from "tailwindcss-animate";

const SIDES = "env(safe-area-inset-left), env(safe-area-inset-right)";

export default {
  darkMode: ["class"],
  // Hover styles only where there is a real pointer. On a phone they stick after a tap.
  future: { hoverOnlyWhenSupported: true },
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    container: {
      center: true,
      // The env() part: a phone on its side keeps text clear of the camera cut-out.
      padding: { DEFAULT: `max(1rem, ${SIDES})`, sm: `max(1.5rem, ${SIDES})`, lg: `max(2rem, ${SIDES})` },
      screens: { "2xl": "1280px" },
    },
    extend: {
      // Stack Sans Text everywhere (loaded in index.css), system fonts while it loads.
      fontFamily: {
        sans: ['"Stack Sans Text"', ...defaultTheme.fontFamily.sans],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        gold: { DEFAULT: "hsl(var(--gold))", foreground: "hsl(var(--gold-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        success: { DEFAULT: "hsl(var(--success))", foreground: "hsl(var(--success-foreground))" },
        whatsapp: { DEFAULT: "hsl(var(--whatsapp))", foreground: "hsl(var(--whatsapp-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))", foreground: "hsl(var(--popover-foreground))" },
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        navy: "hsl(var(--navy))",
      },
      // Gold as text or a focus ring uses the readable "ink" shade in light mode (see index.css).
      textColor: { gold: { DEFAULT: "hsl(var(--gold-ink))", foreground: "hsl(var(--gold-foreground))" } },
      ringColor: { gold: { DEFAULT: "hsl(var(--gold-ink))", foreground: "hsl(var(--gold-foreground))" } },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        xl: "calc(var(--radius) + 4px)",
      },
      keyframes: {
        "fade-in-out": { "0%, 100%": { opacity: "0.3" }, "50%": { opacity: "1" } },
        "slide-up": { "0%": { opacity: "0", transform: "translateY(16px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
      },
      animation: {
        "slide-up": "slide-up 0.5s ease-out both",
      },
    },
  },
  plugins: [animate],
} satisfies Config;
