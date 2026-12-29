"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { useSesion } from "@/lib/sesion";
import { emailDe } from "@/lib/supabase";
import { debeCambiar } from "@/lib/contrasenaTemporal";
import { clienteTemporal } from "@/lib/clienteTemporal";
import { errorTexto } from "@/lib/fmt";
import { Tarjeta, Aviso, Btn, Campo, inputCls } from "@/components/ui";

const EVENTOS = [
  ["entrada", "Entrada"], ["inicio_descanso", "Salgo a comer / descanso"], ["fin_descanso", "Regreso de descanso"], ["salida", "Salida"],
] as const;

// Checador en la caja de la sucursal: cada quien marca con su usuario, contraseña y una foto
export default function Checador() {
  const { ubicacion } = useSesion();
  const video = useRef<HTMLVideoElement>(null);
  const [camara, setCamara] = useState<"cargando" | "lista" | "sin">("cargando");
  const [evento, setEvento] = useState<(typeof EVENTOS)[number][0]>("entrada");
  const [quien, setQuien] = useState("");
  const [clave, setClave] = useState("");
  const [foto, setFoto] = useState<Blob | null>(null);
  const [vista, setVista] = useState("");
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "user", width: 640 } })
      .then((s) => { stream = s; if (video.current) { video.current.srcObject = s; video.current.play().catch(() => {}); } setCamara("lista"); })
      .catch(() => setCamara("sin"));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, []);

  const tomarFoto = () => {
    const v = video.current; if (!v) return;
    const c = document.createElement("canvas"); c.width = 480; c.height = Math.round(480 * (v.videoHeight / v.videoWidth || 0.75));
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => { if (b) { setFoto(b); setVista(URL.createObjectURL(b)); } }, "image/jpeg", 0.8);
  };

  const marcar = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (!ubicacion) return;
    if (!foto && camara === "lista") return setMsg({ t: "error", m: "Tómate la foto antes de marcar." });
    setEnviando(true);
    const c = clienteTemporal();
    const { data: ses, error } = await c.auth.signInWithPassword({ email: emailDe(quien), password: clave });
    setClave("");
    if (error || !ses.user) { setEnviando(false); return setMsg({ t: "error", m: "Usuario o contraseña incorrectos" }); }
    let ruta: string | null = null;
    if (foto) {
      ruta = `${quien.trim().toLowerCase()}/${new Date().toISOString().replace(/[:.]/g, "-")}-${evento}.jpg`;
      const up = await c.storage.from("asistencia").upload(ruta, foto, { contentType: "image/jpeg" });
      if (up.error) ruta = null;
    }
    const temporal = await debeCambiar(c);
    const { data, error: e2 } = await c.rpc("marcar_asistencia", { p_evento: evento, p_ubic: ubicacion.id, p_foto: ruta });
    c.auth.signOut().catch(() => {});
    setEnviando(false);
    if (e2) return setMsg({ t: "error", m: errorTexto(e2) });
    const r = data as { nombre: string; hora: string };
    const hora = new Date(r.hora).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
    setMsg({ t: "ok", m: `${r.nombre}: ${EVENTOS.find((x) => x[0] === evento)![1].toLowerCase()} registrada a las ${hora}.${temporal ? " Recuerda cambiar tu contraseña temporal en Mi STG." : ""}` });
    setQuien(""); setFoto(null); setVista("");
  };

  if (!ubicacion) return <Aviso tipo="info">Primero elige la sucursal en Inicio.</Aviso>;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="font-serif text-4xl">Checador · {ubicacion.nombre}</h1>
      {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
      <Tarjeta>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            {camara === "sin" ? <p className="rounded-xl bg-crema p-4 text-sm text-stone-600">No hay cámara disponible o no se dio permiso. Se puede marcar sin foto, pero administración lo verá así.</p> : (
              <div className="relative overflow-hidden rounded-2xl bg-black">
                {vista && <img src={vista} alt="Tu foto" className="w-full" />}
                {/* El video siempre montado: si se desmonta, el siguiente en checar ve la cámara en negro */}
                <video ref={video} muted playsInline className={`w-full -scale-x-100 ${vista ? "hidden" : ""}`} />
              </div>)}
            {camara === "lista" && (vista
              ? <Btn tipo="secundario" className="mt-2 w-full" onClick={() => { setFoto(null); setVista(""); }}>Repetir foto</Btn>
              : <Btn tipo="secundario" className="mt-2 w-full" onClick={tomarFoto}>Tomar foto</Btn>)}
          </div>
          <form className="space-y-3" onSubmit={marcar} autoComplete="off">
            <div className="grid grid-cols-2 gap-2">
              {EVENTOS.map(([k, t]) => (
                <button type="button" key={k} onClick={() => setEvento(k)}
                  className={`rounded-xl border px-3 py-3 text-sm ${evento === k ? "border-carbon bg-carbon text-oro-claro" : "border-linea bg-white"}`}>{t}</button>))}
            </div>
            <Campo label="Tu usuario"><input className={inputCls} value={quien} onChange={(e) => setQuien(e.target.value)} autoCapitalize="none" autoComplete="off" /></Campo>
            <Campo label="Tu contraseña"><input className={inputCls} type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="new-password" /></Campo>
            <Btn type="submit" className="w-full py-3" disabled={enviando || !quien || !clave}>{enviando ? "Registrando…" : "Marcar"}</Btn>
            <p className="text-xs text-stone-500">La hora la pone el sistema. Si te equivocas, avisa a tu gerente.</p>
          </form>
        </div>
      </Tarjeta>
    </div>
  );
}
