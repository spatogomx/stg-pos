"use client";
import { useEffect } from "react";
import { reportarError } from "@/lib/errores";

export default function RegistrarSW() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const err = (e: ErrorEvent) => reportarError(e.message, String(e.error?.stack || `${e.filename}:${e.lineno}`));
    const rej = (e: PromiseRejectionEvent) => reportarError(String(e.reason?.message || e.reason), String(e.reason?.stack || ""));
    window.addEventListener("error", err); window.addEventListener("unhandledrejection", rej);
    return () => { window.removeEventListener("error", err); window.removeEventListener("unhandledrejection", rej); };
  }, []);
  return null;
}
