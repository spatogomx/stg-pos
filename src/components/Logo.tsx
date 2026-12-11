export default function Logo({ claro = false, grande = false }: { claro?: boolean; grande?: boolean }) {
  return (
    <span className="inline-flex flex-col items-center leading-none">
      <span className={`font-serif font-semibold tracking-[0.28em] ${grande ? "text-4xl" : "text-xl"} ${claro ? "text-oro-claro" : "text-carbon"}`}>SPA TO GO</span>
      <span className={`mt-1 h-px w-full bg-gradient-to-r from-transparent ${claro ? "via-oro" : "via-oro"} to-transparent`} />
      <span className={`mt-1 tracking-[0.4em] ${grande ? "text-xs" : "text-[9px]"} ${claro ? "text-stone-400" : "text-stone-500"}`}>CAJA</span>
    </span>
  );
}
