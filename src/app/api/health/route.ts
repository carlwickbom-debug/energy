import { NextResponse } from "next/server";
import { providerRegistry } from "@/lib/providers/registry";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    providers: providerRegistry.map(({ id, name, enabled }) => ({ id, name, enabled, status: enabled ? "available" : "disabled" })),
  });
}
