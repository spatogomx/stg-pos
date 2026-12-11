import { NextResponse } from "next/server";
import { llavesVapid } from "@/lib/server/push";

export const dynamic = "force-dynamic";
export async function GET() {
  try { return NextResponse.json({ clave: (await llavesVapid()).publicKey }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}
