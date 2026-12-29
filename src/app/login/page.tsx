"use client";
import { useState } from "react";
import { supabase, emailDe } from "@/lib/supabase";
import { Btn, Campo, inputCls, Aviso } from "@/components/ui";
import Logo from "@/components/Logo";

export default function Login() {
  const [usuario, setUsuario] = useState("");
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnviando(true); setError("");
    const u = usuario.trim();
    const email = u.includes("@") ? u : emailDe(u);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password: pass });
    if (error) { setEnviando(false); return setError(`No se pudo entrar con ${email}: ${error.message === "Invalid login credentials" ? "usuario o contraseña incorrectos" : error.message}`); }
    const { data: fila, error: e2 } = await supabase.from("usuarios").select("id,activo,rol").eq("auth_id", data.user.id).maybeSingle();
    setEnviando(false);
    if (e2) { await supabase.auth.signOut(); return setError(`Error al leer tu usuario: ${e2.message}`); }
    if (!fila) { await supabase.auth.signOut(); return setError(`La contraseña es correcta, pero el acceso ${email} no está ligado a ningún usuario de la app. Pide a un administrador que lo ligue.`); }
    if (!fila.activo) { await supabase.auth.signOut(); return setError("Este usuario está desactivado."); }
    window.location.href = fila.rol === "admin" ? "/dashboard" : "/";
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-carbon p-4" style={{ backgroundImage: "radial-gradient(ellipse at top, rgba(176,141,87,0.18), transparent 60%)" }}>
      <form onSubmit={entrar} className="w-full max-w-sm space-y-5 rounded-3xl border border-oro/30 bg-marfil p-9 shadow-2xl">
        <div className="pb-2 text-center"><Logo grande /></div>
        <Campo label="Usuario"><input className={inputCls} value={usuario} onChange={(e) => setUsuario(e.target.value)} autoFocus autoCapitalize="none" /></Campo>
        <Campo label="Contraseña"><input className={inputCls} type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></Campo>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Btn type="submit" disabled={enviando || !usuario || !pass} className="w-full py-3">Entrar</Btn>
      </form>
    </div>
  );
}
