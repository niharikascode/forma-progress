import type { Metadata } from "next";
import "./globals.css";
import "./dark.css";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
export const metadata: Metadata = {
  title: "Forma — Make meaningful progress",
  description:
    "An intentional workspace for your projects, daily focus, and meaningful outputs.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The boot script sets data-theme before React hydrates, so the attribute
    // differs from the server render on purpose.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
