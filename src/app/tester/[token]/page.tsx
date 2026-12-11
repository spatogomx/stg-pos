"use client";
import { use, useEffect, useState } from "react";
import Logo from "@/components/Logo";

// Reduce la foto del celular para que suba rápido aunque la señal sea mala
async function comprimir(f: File): Promise<Blob> {
  const img = await createImageBitmap(f).catch(() => null);
  if (!img) return f;
  const max = 1280, k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise((ok) => c.toBlob((b) => ok(b || f), "image/jpeg", 0.75));
}

export default function FotoTester({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [info, setInfo] = useState<{ producto: string; sucursal: string; asesor: string; usado: boolean; caducado: boolean } | null>(null);
  const [error, setError] = useState("");
  const [estado, setEstado] = useState<"listo" | "subiendo" | "hecho">("listo");
  const [vista, setVista] = useState("");

  useEffect(() => {
    fetch(`/api/tester-foto?token=${token}`).then((r) => r.json()).then((j) => j.error ? setError(j.error) : setInfo(j)).catch(() => setError("Sin conexión"));
  }, [token]);

  const subir = async (f?: File) => {
    if (!f) return;
    setError(""); setEstado("subiendo"); setVista(URL.createObjectURL(f));
    const fd = new FormData(); fd.append("token", token); fd.append("foto", await comprimir(f), "tester.jpg");
    const j = await (await fetch("/api/tester-foto", { method: "POST", body: fd })).json().catch(() => ({ error: "Sin conexión, intenta otra vez" }));
    if (j.error) { setError(j.error); setEstado("listo"); } else setEstado("hecho");
  };

  return (
    <div className="flex min-h-screen flex-col items-center bg-carbon px-5 py-8 text-stone-200">
      <Logo claro />
      <div className="mt-8 w-full max-w-sm rounded-3xl bg-marfil p-6 text-carbon">
        {!info && !error && <p className="text-center">Cargando…</p>}
        {error && <p className="rounded-xl bg-[#fbeeea] p-3 text-center text-[#7a2e22]">{error}</p>}
        {info && (info.usado || estado === "hecho") ? (
          <div className="text-center">
            <div className="text-5xl">✓</div>
            <h1 className="mt-2 font-serif text-3xl">Tester registrado</h1>
            {vista && <img src={vista} alt="" className="mt-4 w-full rounded-xl" />}
            <p className="mt-3 text-sm text-stone-500">Ya puedes cerrar esta página.</p>
          </div>
        ) : info && info.caducado ? (
          <p className="text-center">Este código caducó. Genera otro en la caja.</p>
        ) : info && (
          <div className="text-center">
            <p className="text-xs uppercase tracking-widest text-stone-500">Foto del tester</p>
            <h1 className="mt-1 font-serif text-3xl leading-tight">{info.producto}</h1>
            <p className="mt-1 text-sm text-stone-500">{info.sucursal} · {info.asesor}</p>
            {vista && <img src={vista} alt="" className="mt-4 w-full rounded-xl opacity-60" />}
            <label className={`mt-6 block w-full cursor-pointer rounded-2xl bg-carbon py-6 text-xl font-medium text-oro-claro ${estado === "subiendo" ? "pointer-events-none opacity-50" : ""}`}>
              {estado === "subiendo" ? "Subiendo…" : "📷 Tomar foto"}
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => subir(e.target.files?.[0])} />
            </label>
            <p className="mt-3 text-xs text-stone-500">Que se vea el producto abierto y su etiqueta.</p>
          </div>
        )}
      </div>
    </div>
  );
}
