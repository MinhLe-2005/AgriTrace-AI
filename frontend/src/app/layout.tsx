import type { Metadata } from "next";
import { Be_Vietnam_Pro, JetBrains_Mono, Noto_Serif } from "next/font/google";
import { type ReactNode } from "react";

import "@/app/globals.css";
import { GeminiFloatingBubble } from "@/components/ai-chat/gemini-floating-bubble";
import { PublicLayoutWrapper } from "@/components/layout/public-layout";
import { Providers } from "@/components/providers";
import { Toaster } from "@/components/ui/toaster";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["vietnamese", "latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-sans-vietnam",
  display: "swap",
});

const notoSerif = Noto_Serif({
  subsets: ["vietnamese", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-serif-noto",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["vietnamese", "latin"],
  weight: ["500", "600", "700"],
  variable: "--font-mono-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "AgriTrace – Nông Sản Sạch & Truy Xuất Nguồn Gốc",
    template: "%s | AgriTrace",
  },
  description:
    "Hệ thống quản lý chuỗi cung ứng nông sản sạch và truy xuất nguồn gốc bằng mã QR từ nông trại đến bàn ăn.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={`${beVietnamPro.variable} ${notoSerif.variable} ${jetbrainsMono.variable}`}
    >
      <body suppressHydrationWarning className="antialiased text-[#16261E] bg-[#FBF9F5]">
        <Providers>
          <PublicLayoutWrapper>{children}</PublicLayoutWrapper>
        </Providers>
        <GeminiFloatingBubble />
        <Toaster />
      </body>
    </html>
  );
}
