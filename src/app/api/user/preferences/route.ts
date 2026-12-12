import { NextResponse } from "next/server";
import { getOrCreateUser } from "@/db/users";
import {
  DEFAULT_USER_PREFERENCES,
  getUserPreferences,
  upsertUserPreferences,
} from "@/db/preferences";
import { requireFirebaseAuth } from "@/lib/auth";
import { isSupportedCountry } from "@/lib/providers/coverage";

export const dynamic = "force-dynamic";

const SUPPORTED_ZONES = new Set(["SE1", "SE2", "SE3", "SE4"]);
const SUPPORTED_LOCATIONS = new Set([
  "Stockholm",
  "Oslo",
  "Copenhagen",
  "Helsinki",
  "Reykjavik",
  "Tallinn",
  "Riga",
  "Vilnius",
]);

export async function GET(request: Request) {
  const decoded = await requireFirebaseAuth(request);
  if (!decoded) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await getOrCreateUser(decoded.uid, decoded.email ?? "");
    const preferences = await getUserPreferences(decoded.uid);
    return NextResponse.json(
      {
        user: { uid: decoded.uid, email: decoded.email ?? "" },
        preferences,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Failed to load user preferences:", error);
    return NextResponse.json(
      {
        error: "Unable to load saved preferences right now.",
        preferences: DEFAULT_USER_PREFERENCES,
      },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  const decoded = await requireFirebaseAuth(request);
  if (!decoded) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const candidate = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const preferredCountry =
    typeof candidate.preferredCountry === "string" && isSupportedCountry(candidate.preferredCountry)
      ? candidate.preferredCountry
      : DEFAULT_USER_PREFERENCES.preferredCountry;
  const preferredZone =
    typeof candidate.preferredZone === "string" && SUPPORTED_ZONES.has(candidate.preferredZone)
      ? candidate.preferredZone
      : DEFAULT_USER_PREFERENCES.preferredZone;
  const preferredLocation =
    typeof candidate.preferredLocation === "string" && SUPPORTED_LOCATIONS.has(candidate.preferredLocation)
      ? candidate.preferredLocation
      : DEFAULT_USER_PREFERENCES.preferredLocation;

  try {
    const preferences = await upsertUserPreferences(decoded.uid, decoded.email ?? "", {
      preferredCountry,
      preferredZone,
      preferredLocation,
    });
    return NextResponse.json({ status: "ok", preferences });
  } catch (error) {
    console.error("Failed to save user preferences:", error);
    return NextResponse.json({ error: "Unable to save preferences right now." }, { status: 500 });
  }
}
