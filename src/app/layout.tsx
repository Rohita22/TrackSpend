import { Suspense, type ReactNode } from "react";
import { Shell } from "@/components/shell/Shell";
import { themeScript, Toaster } from "@/components/ui";
import "./globals.css";

export const metadata = { title: "Trackspend", icons: { icon: "data:," } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        {/* First in the body, not in the head: there React reports a hydration error on some loads. */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <Suspense>
          <Shell>{children}</Shell>
        </Suspense>
        <Toaster />
      </body>
    </html>
  );
}
