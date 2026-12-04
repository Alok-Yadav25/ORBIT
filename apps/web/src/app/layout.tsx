import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "@/components/providers";

const jakartaSans = localFont({
  src: "../assets/fonts/plus-jakarta-sans.ttf",
  weight: "400 700",
  variable: "--font-sans",
  display: "swap",
});

const spaceGrotesk = localFont({
  src: "../assets/fonts/space-grotesk.ttf",
  weight: "500 700",
  variable: "--font-display",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "../assets/fonts/jetbrains-mono.ttf",
  weight: "400 700",
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ORBIT — Space Debris Intelligence, Satellite Visualization & Orbital Simulation",
  description:
    "Beyond the atmosphere. Into the intelligence of space. Interactive 3D orbital explorer combining SGP4 propagation, CelesTrak GP/SATCAT/SOCRATES data, and scientific simulations.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} ${jakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen antialiased selection:bg-sky-400/25 selection:text-sky-100">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
