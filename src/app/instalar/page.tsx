"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";

type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

// Página pública para instalar la app en las computadoras y tabletas de las sucursales
export default function Instalar() {
  const [evt, setEvt] = useState<Prompt | null>(null);
  const [instalada, setInstalada] = useState(false);
  const [qr, setQr] = useState("");
  const [so, setSo] = useState<"ios" | "android" | "pc">("pc");
  useEffect(() => {
    const ua = navigator.userAgent;
    setSo(/iPad|iPhone|Macintosh.*Mobile|Macintosh(?=.*Safari)(?!.*Chrome)/.test(ua) && "ontouchend" in document ? "ios" : /Android/.test(ua) ? "android" : "pc");
    setInstalada(window.matchMedia("(display-mode: standalone)").matches);
    const f = (e: Event) => { e.preventDefault(); setEvt(e as Prompt); };
    window.addEventListener("beforeinstallprompt", f);
    window.addEventListener("appinstalled", () => setInstalada(true));
    QRCode.toDataURL(`${location.origin}/instalar`, { margin: 1, width: 360 }).then(setQr);
    return () => window.removeEventListener("beforeinstallprompt", f);
  }, []);
  const pasos: Record<typeof so, string[]> = {
    pc: ["Abre esta página en Google Chrome o Microsoft Edge.", "Toca el botón Instalar de abajo (o el ícono de instalar en la barra de direcciones).", "Se crea el ícono de Spa To Go en el escritorio y en el menú de inicio."],
    android: ["Abre esta página en Google Chrome.", "Toca Instalar (o el menú ⋮ → Instalar app).", "Aparece el ícono de Spa To Go en la pantalla de inicio."],
    ios: ["Abre esta página en Safari.", "Toca Compartir (el cuadro con la flecha hacia arriba).", "Elige “Agregar a pantalla de inicio” y luego Agregar."],
  };
  return (
    <main style={{ minHeight: "100vh", background: "#1c1a17", color: "#f3e3b5", fontFamily: "Inter, Arial, sans-serif", padding: "40px 20px" }}>
      <div style={{ maxWidth: 520, margin: "0 auto", textAlign: "center" }}>
        <img src="/icono-192.png" alt="" style={{ width: 96, height: 96, borderRadius: 22, margin: "0 auto" }} />
        <h1 style={{ fontFamily: "Cormorant Garamond, Georgia, serif", fontSize: 40, letterSpacing: ".2em", fontWeight: 500, margin: "18px 0 4px" }}>SPA TO GO</h1>
        <p style={{ letterSpacing: ".4em", fontSize: 11, opacity: .8 }}>CAJA</p>
        {instalada ? <p style={{ marginTop: 28 }}>La app ya está instalada en este equipo. Ábrela desde su ícono.</p> : <>
          {evt && <button onClick={async () => { await evt.prompt(); const r = await evt.userChoice; if (r.outcome === "accepted") setInstalada(true); setEvt(null); }}
            style={{ marginTop: 28, width: "100%", padding: "16px 0", fontSize: 18, fontWeight: 600, border: 0, borderRadius: 14, background: "#b08d57", color: "#1c1a17" }}>Instalar Spa To Go</button>}
          <ol style={{ textAlign: "left", marginTop: 28, lineHeight: 1.7, paddingLeft: 20, listStyle: "decimal" }}>{pasos[so].map((p) => <li key={p}>{p}</li>)}</ol>
        </>}
        {qr && <div style={{ marginTop: 32 }}><img src={qr} alt="Código QR para instalar" style={{ width: 180, borderRadius: 12, margin: "0 auto", background: "#fff", padding: 8 }} />
          <p style={{ fontSize: 13, opacity: .8, marginTop: 8 }}>Escanéalo con la tableta o el celular para instalarla ahí.</p></div>}
        <Link href="/" style={{ display: "inline-block", marginTop: 28, color: "#f3e3b5", fontSize: 14 }}>Entrar sin instalar</Link>
      </div>
    </main>
  );
}
