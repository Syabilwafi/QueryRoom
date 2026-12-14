import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";

import "../index.css";
import Header from "@/components/header";
import Providers from "@/components/providers";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const ibmPlexMono = IBM_Plex_Mono({
  variable: "--font-ibm-plex-mono",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Queryroom · Campus Festival Database Lab",
    template: "%s · Queryroom",
  },
  description:
    "Work through a student-run festival's bookings, waitlists and check-ins with an interactive PostgreSQL database.",
};

export const viewport: Viewport = {
  themeColor: "#202d31",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${ibmPlexMono.variable} qr-shell antialiased`}>
        <Providers>
          <a className="skip" href="#main">
            Skip to content
          </a>
          <Header />
          <main id="main" className="qr-main" tabIndex={-1}>
            {children}
          </main>
          <footer className="qr-footer">
            <strong>Queryroom</strong>
            <span>Campus Festival · Database final practice</span>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
