import { eq } from "drizzle-orm";
import { db } from "./index";
import { userPreferences, users } from "./schema";
import { getOrCreateUser } from "./users";

export interface UserPreferencesInput {
  preferredCountry: string;
  preferredZone: string;
  preferredLocation: string;
}

export const DEFAULT_USER_PREFERENCES: UserPreferencesInput = {
  preferredCountry: "Nordic & Baltic",
  preferredZone: "SE3",
  preferredLocation: "Stockholm",
};

export async function getUserPreferences(uid: string): Promise<UserPreferencesInput> {
  try {
    const rows = await db
      .select({
        preferredCountry: userPreferences.preferredCountry,
        preferredZone: userPreferences.preferredZone,
        preferredLocation: userPreferences.preferredLocation,
      })
      .from(userPreferences)
      .innerJoin(users, eq(userPreferences.userId, users.id))
      .where(eq(users.uid, uid))
      .limit(1);

    return rows[0] ?? DEFAULT_USER_PREFERENCES;
  } catch (error) {
    console.error("Database query failed while loading user preferences:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

export async function upsertUserPreferences(
  uid: string,
  email: string,
  preferences: UserPreferencesInput,
): Promise<UserPreferencesInput> {
  const userRecord = await getOrCreateUser(uid, email);
  try {
    const result = await db
      .insert(userPreferences)
      .values({
        userId: userRecord.id,
        preferredCountry: preferences.preferredCountry,
        preferredZone: preferences.preferredZone,
        preferredLocation: preferences.preferredLocation,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userPreferences.userId,
        set: {
          preferredCountry: preferences.preferredCountry,
          preferredZone: preferences.preferredZone,
          preferredLocation: preferences.preferredLocation,
          updatedAt: new Date(),
        },
      })
      .returning({
        preferredCountry: userPreferences.preferredCountry,
        preferredZone: userPreferences.preferredZone,
        preferredLocation: userPreferences.preferredLocation,
      });

    return result[0];
  } catch (error) {
    console.error("Database query failed while saving user preferences:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
