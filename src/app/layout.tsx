import type { Metadata } from "next";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/cormorant-garamond/700.css";
import "@fontsource-variable/inter";
import "./globals.css";
import { SesionProvider } from "@/lib/sesion";
import Marco from "@/components/Marco";

export const metadata: Metadata = { title: "Spa To Go · Caja" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <SesionProvider>
          <Marco>{children}</Marco>
        </SesionProvider>
      </body>
    </html>
  );
}
