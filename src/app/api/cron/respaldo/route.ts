import { NextResponse } from "next/server";
import { esCron } from "@/lib/server/cron";
import { hacerRespaldo } from "@/lib/server/respaldo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// La base lo llama todos los días a las 3:10 am (pg_cron + pg_net)
export async function GET(req: Request) {
  if (!(await esCron(req))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return NextResponse.json(await hacerRespaldo());
}
