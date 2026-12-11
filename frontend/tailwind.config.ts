import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      borderRadius: { xl: "0.875rem", "2xl": "1.25rem", "3xl": "1.75rem" },
      boxShadow: {
        card: "0 12px 32px hsl(var(--shadow) / 0.07)",
        bento: "0 14px 36px -8px rgba(20, 83, 45, 0.09), 0 2px 8px -2px rgba(20, 83, 45, 0.04)",
      },
      fontFamily: {
        sans: ["var(--font-sans-vietnam)", "'Be Vietnam Pro'", "system-ui", "sans-serif"],
        serif: ["var(--font-serif-noto)", "'Noto Serif'", "var(--font-sans-vietnam)", "'Be Vietnam Pro'", "'Times New Roman'", "serif"],
        mono: ["var(--font-mono-jetbrains)", "'JetBrains Mono'", "monospace"],
      },
      colors: {
        background: "hsl(var(--background) / <alpha-value>)",
        foreground: "hsl(var(--foreground) / <alpha-value>)",
        surface: "hsl(var(--surface) / <alpha-value>)",
        card: "hsl(var(--card) / <alpha-value>)",
        muted: "hsl(var(--muted) / <alpha-value>)",
        "muted-foreground": "hsl(var(--muted-foreground) / <alpha-value>)",
        border: "hsl(var(--border) / <alpha-value>)",
        primary: { DEFAULT: "hsl(var(--primary) / <alpha-value>)", foreground: "hsl(var(--primary-foreground) / <alpha-value>)" },
        accent: { DEFAULT: "hsl(var(--accent) / <alpha-value>)", foreground: "hsl(var(--accent-foreground) / <alpha-value>)" },
        success: { DEFAULT: "hsl(var(--success) / <alpha-value>)", foreground: "hsl(var(--success-foreground) / <alpha-value>)" },
        warning: { DEFAULT: "hsl(var(--warning) / <alpha-value>)", foreground: "hsl(var(--warning-foreground) / <alpha-value>)" },
        danger: { DEFAULT: "hsl(var(--danger) / <alpha-value>)", foreground: "hsl(var(--danger-foreground) / <alpha-value>)" }
      }
    }
  },
  plugins: []
};

export default config;
