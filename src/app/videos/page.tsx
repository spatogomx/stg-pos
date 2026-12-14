"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useSesion } from "@/lib/sesion";
import { Btn, Tarjeta, Aviso, inputCls } from "@/components/ui";

type V = { id: number; titulo: string; url: string; categoria: string | null; orden: number; activo: boolean };

// Saca el id de YouTube de cualquier forma de link (watch, youtu.be, shorts, embed)
const idYT = (url: string) => {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/);
  return m ? m[1] : null;
};

export default function Videos() {
  const { usuario } = useSesion();
  const admin = usuario?.rol === "admin";
  const [vs, setVs] = useState<V[]>([]);
  const [cat, setCat] = useState("Todos");
  const [viendo, setViendo] = useState<V | null>(null);
  const [n, setN] = useState({ titulo: "", url: "", categoria: "" });
  const [msg, setMsg] = useState<{ t: "ok" | "error"; m: string } | null>(null);
  const [editar, setEditar] = useState(false);

  const cargar = useCallback(async () => {
    const { data } = await supabase.from("videos").select("*").order("orden").order("id", { ascending: false });
    setVs((data as V[]) || []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const activos = vs.filter((v) => v.activo || editar);
  const cats = useMemo(() => ["Todos", ...new Set(activos.map((v) => v.categoria).filter(Boolean) as string[])], [activos]);
  const vista = activos.filter((v) => cat === "Todos" || v.categoria === cat);

  const agregar = async () => {
    setMsg(null);
    if (!idYT(n.url)) return setMsg({ t: "error", m: "Pega un link de YouTube (video o short)" });
    const { error } = await supabase.from("videos").insert({ titulo: n.titulo.trim(), url: n.url.trim(), categoria: n.categoria.trim() || null });
    if (error) return setMsg({ t: "error", m: error.message });
    setN({ titulo: "", url: "", categoria: n.categoria }); setMsg({ t: "ok", m: "Video agregado" }); cargar();
  };
  const cambiar = async (v: V, cambio: Partial<V>) => { await supabase.from("videos").update(cambio).eq("id", v.id); cargar(); };
  const borrar = async (v: V) => { await supabase.from("videos").delete().eq("id", v.id); cargar(); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-serif text-4xl">Videos</h1>
        <div className="flex flex-wrap gap-2">
          {cats.length > 2 && cats.map((c) => (
            <button key={c} onClick={() => setCat(c)} className={`rounded-full px-4 py-1.5 text-sm ${cat === c ? "bg-carbon text-oro-claro" : "border border-linea bg-white"}`}>{c}</button>
          ))}
          {admin && <Btn tipo="secundario" onClick={() => setEditar(!editar)}>{editar ? "Listo" : "Administrar videos"}</Btn>}
        </div>
      </div>

      {admin && editar && (
        <Tarjeta titulo="Agregar video">
          <div className="grid gap-2 md:grid-cols-[1.4fr_1fr_0.8fr_auto]">
            <input className={inputCls} placeholder="Link de YouTube" value={n.url} onChange={(e) => setN({ ...n, url: e.target.value })} />
            <input className={inputCls} placeholder="Título (ej. Cómo usar el Suero Rosa Negra)" value={n.titulo} onChange={(e) => setN({ ...n, titulo: e.target.value })} />
            <input className={inputCls} placeholder="Categoría (ej. Gratiae)" value={n.categoria} onChange={(e) => setN({ ...n, categoria: e.target.value })} />
            <Btn onClick={agregar} disabled={!n.url || !n.titulo}>Agregar</Btn>
          </div>
          {msg && <div className="mt-2"><Aviso tipo={msg.t}>{msg.m}</Aviso></div>}
        </Tarjeta>
      )}

      {vista.length === 0 && <Tarjeta><p className="py-6 text-center text-stone-500">{admin ? "Aún no hay videos. Toca “Administrar videos” para agregar el primero." : "Aún no hay videos."}</p></Tarjeta>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {vista.map((v) => {
          const id = idYT(v.url);
          return (
            <div key={v.id} className={`overflow-hidden rounded-2xl border border-linea bg-white ${!v.activo ? "opacity-50" : ""}`}>
              <button className="group relative block w-full" onClick={() => setViendo(v)}>
                {id && <img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" className="aspect-video w-full object-cover" />}
                <span className="absolute inset-0 flex items-center justify-center bg-black/10 transition group-hover:bg-black/25">
                  <span className="flex h-16 w-16 items-center justify-center rounded-full bg-carbon/80 text-2xl text-oro-claro">▶</span>
                </span>
              </button>
              <div className="px-4 py-3">
                <div className="font-medium">{v.titulo}</div>
                {v.categoria && <div className="text-xs uppercase tracking-wider text-stone-500">{v.categoria}</div>}
                {admin && editar && (
                  <div className="mt-2 flex gap-3 text-xs">
                    <button className="underline" onClick={() => cambiar(v, { activo: !v.activo })}>{v.activo ? "Ocultar" : "Mostrar"}</button>
                    <button className="underline" onClick={() => cambiar(v, { orden: v.orden - 1 })}>Subir</button>
                    <button className="underline" onClick={() => cambiar(v, { orden: v.orden + 1 })}>Bajar</button>
                    <button className="text-[#7a2e22] underline" onClick={() => borrar(v)}>Borrar</button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {viendo && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-4" onClick={() => setViendo(null)}>
          <div className="w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between text-oro-claro">
              <span className="font-serif text-2xl">{viendo.titulo}</span>
              <button className="rounded-full border border-oro/50 px-4 py-1.5 text-sm" onClick={() => setViendo(null)}>Cerrar ✕</button>
            </div>
            <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
              <iframe className="h-full w-full" src={`https://www.youtube-nocookie.com/embed/${idYT(viendo.url)}?autoplay=1&rel=0&modestbranding=1`}
                title={viendo.titulo} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
