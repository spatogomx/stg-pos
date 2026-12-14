'use client';
export default function ErrorProyecciones({ error }: { error: Error }) {
  const esquema = /schema|inventario|PGRST/i.test(error.message);
  return (
    <div className="max-w-xl mx-auto my-16 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900 space-y-2">
      <p className="font-medium">Las proyecciones todavía no están listas.</p>
      {esquema ? (
        <p className="text-sm">Falta instalar el módulo o hacer visible el esquema <b>inventario</b>: en Supabase ve a Project Settings → Data API → Exposed schemas, agrega <b>inventario</b> y guarda.</p>
      ) : (
        <p className="text-sm">Detalle: {error.message}</p>
      )}
    </div>
  );
}
