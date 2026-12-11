import type { Metadata } from "next";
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
