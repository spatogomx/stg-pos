"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, emailDe } from "@/lib/supabase";
import { Btn, Campo, inputCls, Aviso } from "@/components/ui";

export default function Login() {
  const [usuario, setUsuario] = useState("");
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const router = useRouter();

  const entrar = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnviando(true); setError("");
    const { error } = await supabase.auth.signInWithPassword({ email: emailDe(usuario), password: pass });
    setEnviando(false);
    if (error) setError("Usuario o contraseña incorrectos");
    else router.replace("/");
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={entrar} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-8 shadow">
        <h1 className="text-center text-2xl font-bold text-teal-800">Spa To Go · Caja</h1>
        <Campo label="Usuario"><input className={inputCls} value={usuario} onChange={(e) => setUsuario(e.target.value)} autoFocus autoCapitalize="none" /></Campo>
        <Campo label="Contraseña"><input className={inputCls} type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></Campo>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <Btn type="submit" disabled={enviando || !usuario || !pass} className="w-full">Entrar</Btn>
      </form>
    </div>
  );
}
