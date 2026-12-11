import type { Metadata, Viewport } from "next";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/cormorant-garamond/700.css";
import "@fontsource-variable/inter";
import "./globals.css";
import { SesionProvider } from "@/lib/sesion";
import Marco from "@/components/Marco";
import RegistrarSW from "@/components/RegistrarSW";

export const metadata: Metadata = {
  title: "Spa To Go · Caja",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icono-192.png", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Spa To Go", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#1c1a17" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <RegistrarSW />
        <SesionProvider>
          <Marco>{children}</Marco>
        </SesionProvider>
      </body>
    </html>
  );
}
