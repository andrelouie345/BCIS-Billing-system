import { pgTable, text, timestamp, varchar, bigint, integer } from 'drizzle-orm/pg-core';

export const numberCounters = pgTable('number_counters', {
  seriesName: varchar('series_name', { length: 50 }).primaryKey(),
  prefix: varchar('prefix', { length: 20 }).notNull().default(''),
  currentValue: bigint('current_value', { mode: 'bigint' }).notNull().default(0n),
  padding: integer('padding').notNull().default(6),
  description: text('description'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export type NumberCounter = typeof numberCounters.$inferSelect;
export type NewNumberCounter = typeof numberCounters.$inferInsert;
