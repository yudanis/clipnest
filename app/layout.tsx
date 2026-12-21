import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/manrope/index.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./globals.css";
import { AppHeader } from "@/components/app-header";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: {
    default: "Clipnest — record, share, discuss",
    template: "%s · Clipnest",
  },
  description:
    "A calm, self-hosted home for screen and camera recordings, with titles, notes and timestamped comments.",
  applicationName: "Clipnest",
};

export const viewport: Viewport = {
  themeColor: "#f6f3ee",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const user = await getCurrentUser();
  return (
    <html lang="en">
      <body>
        <AppHeader user={user} />
        {children}
      </body>
    </html>
  );
}
