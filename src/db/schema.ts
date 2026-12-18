import { relations } from "drizzle-orm";
import {
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userPreferences = pgTable("user_preferences", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  preferredCountry: text("preferred_country").notNull().default("Nordic & Baltic"),
  preferredZone: text("preferred_zone").notNull().default("SE3"),
  preferredLocation: text("preferred_location").notNull().default("Stockholm"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const normalizedPoints = pgTable(
  "normalized_points",
  {
    id: serial("id").primaryKey(),
    timestamp: timestamp("timestamp", { withTimezone: true }).notNull(),
    timeEnd: timestamp("time_end", { withTimezone: true }),
    country: text("country").notNull(),
    biddingZone: text("bidding_zone"),
    category: text("category").notNull(),
    subcategory: text("subcategory").notNull(),
    value: doublePrecision("value").notNull(),
    unit: text("unit").notNull(),
    status: text("status").notNull(),
    source: text("source").notNull(),
    sourceUrl: text("source_url"),
    retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    quality: text("quality").notNull(),
    biddingZoneKey: text("bidding_zone_key").notNull().default(""),
  },
  (table) => [
    uniqueIndex("normalized_points_unique_idx").on(
      table.timestamp,
      table.category,
      table.subcategory,
      table.source,
      table.country,
      table.biddingZoneKey,
    ),
    index("normalized_points_lookup_idx").on(table.category, table.country, table.timestamp),
    index("normalized_points_source_idx").on(table.source, table.retrievedAt),
  ],
);

export const dashboardCache = pgTable(
  "dashboard_cache",
  {
    id: serial("id").primaryKey(),
    cacheKey: text("cache_key").notNull().unique(),
    route: text("route").notNull(),
    source: text("source").notNull(),
    payloadJson: text("payload_json").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    validFrom: timestamp("valid_from", { withTimezone: true }).notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("dashboard_cache_key_idx").on(table.cacheKey),
    index("dashboard_cache_valid_idx").on(table.cacheKey, table.validUntil),
  ],
);

export const usersRelations = relations(users, ({ one }) => ({
  preferences: one(userPreferences, {
    fields: [users.id],
    references: [userPreferences.userId],
  }),
}));

export const userPreferencesRelations = relations(userPreferences, ({ one }) => ({
  user: one(users, {
    fields: [userPreferences.userId],
    references: [users.id],
  }),
}));
