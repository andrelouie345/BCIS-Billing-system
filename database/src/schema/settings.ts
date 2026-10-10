import { pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';

export const applicationSettings = pgTable('application_settings', {
  key: varchar('key', { length: 100 }).primaryKey(),
  value: text('value').notNull(),
  description: text('description'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: text('updated_by'),
});

export type ApplicationSetting = typeof applicationSettings.$inferSelect;
export type NewApplicationSetting = typeof applicationSettings.$inferInsert;
