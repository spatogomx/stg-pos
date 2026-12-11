"use client";
import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { supabase } from "@/lib/supabase";
import { fecha, errorTexto } from "@/lib/fmt";
import { Btn, Tarjeta, Aviso, inputCls } from "./ui";

type Prod = { id: number; nombre: string; cantidad: number };
type Activo = { id: number; abierto: string; foto_url: string; comentario: string | null; productos: { nombre: string }; usuarios: { nombre: string } | null };

export default function AbrirTester({ ubicacionId, productos, onCambio }: { ubicacionId: number; productos: Prod[]; onCambio: () => void }) {
  const [prod, setProd] = useState("");
  const [com, setCom] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [qr, setQr] = useState("");
  const [listo, setListo] = useState<{ foto: string } | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [msg, setMsg] = useState<{ t: "error" | "ok"; m: string } | null>(null);
  const [activos, setActivos] = useState<Activo[]>([]);
  const [baja, setBaja] = useState<Record<number, string>>({});

  const cargarActivos = useCallback(async () => {
    const { data } = await supabase.from("testers").select("id,abierto,foto_url,comentario,productos(nombre),usuarios:abierto_por(nombre)")
      .eq("ubicacion_id", ubicacionId).eq("activo", true).order("abierto", { ascending: false });
    setActivos((data as unknown as Activo[]) || []);
  }, [ubicacionId]);
  useEffect(() => { cargarActivos(); }, [cargarActivos]);

  // Mientras se espera la foto del celular, revisa cada 3 segundos
  useEffect(() => {
    if (!token || listo) return;
    const t = setInterval(async () => {
      const { data } = await supabase.from("tester_solicitudes").select("tester_id,testers(foto_url)").eq("token", token).single();
      if (data?.tester_id) {
        setListo({ foto: (data.testers as unknown as { foto_url: string })?.foto_url }); clearInterval(t); cargarActivos(); onCambio();
      }
    }, 3000);
    return () => clearInterval(t);
  }, [token, listo, cargarActivos, onCambio]);

  const empezar = async () => {
    setMsg(null); setListo(null);
    const { data, error } = await supabase.rpc("solicitar_tester", { p_ubic: ubicacionId, p_prod: Number(prod), p_com: com || null });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    const tk = data as string; setToken(tk);
    setQr(await QRCode.toDataURL(`${window.location.origin}/tester/${tk}`, { width: 260, margin: 1, color: { dark: "#1c1a17", light: "#faf7f2" } }));
  };

  const subirAqui = async (f?: File) => {
    if (!f || !token) return;
    setSubiendo(true);
    const fd = new FormData(); fd.append("token", token); fd.append("foto", f);
    const j = await (await fetch("/api/tester-foto", { method: "POST", body: fd })).json().catch(() => ({ error: "Sin conexión" }));
    setSubiendo(false);
    if (j.error) return setMsg({ t: "error", m: j.error });
    setListo({ foto: j.url }); cargarActivos(); onCambio();
  };

  const reiniciar = () => { setToken(null); setQr(""); setListo(null); setProd(""); setCom(""); };

  const darDeBaja = async (id: number) => {
    const { error } = await supabase.rpc("cerrar_tester", { p_id: id, p_motivo: baja[id] || "" });
    if (error) return setMsg({ t: "error", m: errorTexto(error) });
    cargarActivos();
  };

  return (
    <Tarjeta titulo="Testers">
      {msg && <div className="mb-3"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
      {!token ? (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <select className={inputCls} value={prod} onChange={(e) => setProd(e.target.value)}>
            <option value="">Producto para tester…</option>
            {productos.map((p) => <option key={p.id} value={p.id}>{p.nombre} ({p.cantidad} pz)</option>)}
          </select>
          <input className={inputCls} placeholder="Comentario (opcional)" value={com} onChange={(e) => setCom(e.target.value)} />
          <Btn onClick={empezar} disabled={!prod}>Abrir tester</Btn>
        </div>
      ) : listo ? (
        <div className="flex flex-wrap items-center gap-4">
          {listo.foto && <img src={listo.foto} alt="" className="h-32 w-32 rounded-xl object-cover" />}
          <div><div className="font-serif text-2xl">✓ Tester registrado</div><p className="text-sm text-stone-500">Se descontó del inventario y se avisó a dirección.</p>
            <Btn className="mt-2" tipo="secundario" onClick={reiniciar}>Listo</Btn></div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-6">
          {qr && <img src={qr} alt="Código QR" className="h-56 w-56 rounded-xl border border-linea" />}
          <div className="max-w-xs space-y-2 text-sm">
            <div className="font-serif text-2xl text-carbon">Escanea con tu celular</div>
            <p>Abre la cámara de tu celular, apunta a este código y toma la foto del tester. Aquí aparece solo cuando llegue.</p>
            <p className="text-xs text-stone-500">El código sirve una vez y caduca en 15 minutos.</p>
            <p className="animate-pulse text-oro-oscuro">Esperando la foto…</p>
            <label className="block cursor-pointer text-xs text-stone-500 underline">{subiendo ? "Subiendo…" : "¿Sin celular? Sube la foto desde esta computadora"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => subirAqui(e.target.files?.[0])} /></label>
            <button className="text-xs text-stone-400 underline" onClick={reiniciar}>Cancelar</button>
          </div>
        </div>
      )}

      {activos.length > 0 && (
        <div className="mt-5 border-t border-crema pt-4">
          <div className="mb-2 text-xs font-medium uppercase tracking-wider text-stone-500">Testers abiertos en esta sucursal</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {activos.map((t) => (
              <div key={t.id} className="flex gap-3 rounded-xl border border-linea p-2">
                <a href={t.foto_url} target="_blank" rel="noreferrer"><img src={t.foto_url} alt="" className="h-20 w-20 rounded-lg object-cover" /></a>
                <div className="flex-1 text-sm">
                  <div className="font-medium">{t.productos?.nombre}</div>
                  <div className="text-xs text-stone-500">{fecha(t.abierto)} · {t.usuarios?.nombre}</div>
                  <div className="mt-1 flex gap-1">
                    <select className="flex-1 rounded border px-1 py-0.5 text-xs" value={baja[t.id] || ""} onChange={(e) => setBaja({ ...baja, [t.id]: e.target.value })}>
                      <option value="">Dar de baja…</option><option>Se acabó</option><option>Se rompió</option><option>Caducó</option><option>Se cambió por uno nuevo</option>
                    </select>
                    <button className="text-xs text-oro-oscuro underline disabled:opacity-30" disabled={!baja[t.id]} onClick={() => darDeBaja(t.id)}>OK</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Tarjeta>
  );
}
