import type React from "react";
import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Nunito } from "next/font/google";
import { AppWrapper } from "@/components/app-wrapper";
import "./globals.css";

const nunito = Nunito({ subsets: ["latin", "vietnamese"], display: "swap" });
const cormorant = Cormorant_Garamond({
  subsets: ["latin", "vietnamese"],
  weight: ["600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Chess Master Online",
  description: "Cờ vua trực tuyến cho hai người chơi: tạo phòng, mời bạn bè hoặc tìm đối thủ ngẫu nhiên.",
    generator: 'v0.app'
};

export const viewport: Viewport = {
  themeColor: "#12301f",
  width: "device-width",
  initialScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className="bg-background">
      <head>
        <style>{`
html {
  font-family: ${nunito.style.fontFamily};
  --font-chess-sans: ${nunito.style.fontFamily};
  --font-chess-display: ${cormorant.style.fontFamily};
}
        `}</style>
      </head>
      <body>
        <AppWrapper>{children}</AppWrapper>
      </body>
    </html>
  );
}
