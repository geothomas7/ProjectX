import {
  pgEnum,
  pgTable,
  text,
  uuid,
  integer,
  jsonb,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

export const scormJobStatusEnum = pgEnum("scorm_job_status", [
  "awaiting_upload",
  "uploaded",
  "processing",
  "converting",
  "packaging",
  "ready",
  "failed",
  "expired",
]);

export const scormJobsTable = pgTable(
  "scorm_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: scormJobStatusEnum("status").notNull().default("awaiting_upload"),
    originalFilename: text("original_filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sourceObjectId: text("source_object_id").notNull(),
    pageCount: integer("page_count"),
    thumbnailObjectIds: jsonb("thumbnail_object_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    scormPackageObjectIds: jsonb("scorm_package_object_ids")
      .$type<{ v1_2?: string; v2004?: string }>()
      .notNull()
      .default({}),
    courseTitle: text("course_title"),
    leadEmail: text("lead_email"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    statusIdx: index("scorm_jobs_status_idx").on(t.status),
    expiresIdx: index("scorm_jobs_expires_idx").on(t.expiresAt),
  }),
);

export const scormConverterLeadsTable = pgTable(
  "scorm_converter_leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    jobId: uuid("job_id"),
    originalFilename: text("original_filename"),
    courseTitle: text("course_title"),
    scormVersion: text("scorm_version"),
    fileType: text("file_type"),
    source: text("source").notNull().default("scorm-converter"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    emailIdx: index("scorm_converter_leads_email_idx").on(t.email),
    createdIdx: index("scorm_converter_leads_created_idx").on(t.createdAt),
  }),
);

export type ScormJob = typeof scormJobsTable.$inferSelect;
export type ScormConverterLead = typeof scormConverterLeadsTable.$inferSelect;
