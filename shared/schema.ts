import { pgTable, text, serial, integer, boolean, timestamp, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

// Optimization Job Schema
export const optimizationJobs = pgTable("optimization_jobs", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  optimizeImages: boolean("optimize_images").default(false),
  compressionLevel: integer("compression_level").default(80),
  downloadFonts: boolean("download_fonts").default(false),
  embedFonts: boolean("embed_fonts").default(false),
  usePictureSources: boolean("use_picture_sources").default(false),
  optimizeJavaScript: boolean("optimize_javascript").default(false),
  optimizeLocalCssOnly: boolean("optimize_local_css_only").default(false),
  optimizeSingleCss: boolean("optimize_single_css").default(false),
  singleCssFileName: text("single_css_file_name"),
  optimizeSingleJs: boolean("optimize_single_js").default(false),
  singleJsFileName: text("single_js_file_name"),
  status: text("status").notNull().default("pending"),
  error: text("error"),
  originalSizes: jsonb("original_sizes").$type<{
    js?: number,
    css?: number,
    html?: number,
    images?: number
  }>(),
  optimizedSizes: jsonb("optimized_sizes").$type<{
    js?: number,
    css?: number,
    html?: number,
    images?: number
  }>(),
  fileStats: jsonb("file_stats").$type<{
    jsCount?: number,
    cssCount?: number,
    imageCount?: number,
    requestsSaved?: number
  }>(),
  packagePath: text("package_path"),
  packageSize: integer("package_size"),
  packageName: text("package_name"),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
});

export const insertOptimizationJobSchema = createInsertSchema(optimizationJobs).pick({
  url: true,
  optimizeImages: true,
  compressionLevel: true,
  downloadFonts: true,
  embedFonts: true,
  usePictureSources: true,
  optimizeJavaScript: true,
  optimizeLocalCssOnly: true,
  optimizeSingleCss: true,
  singleCssFileName: true,
  optimizeSingleJs: true,
  singleJsFileName: true
});

export type InsertOptimizationJob = z.infer<typeof insertOptimizationJobSchema>;
export type OptimizationJob = typeof optimizationJobs.$inferSelect;

// Step status types
export type StepStatus = "pending" | "processing" | "completed" | "error";

// Step details types
export type JSStepDetails = {
  count: number;
  original: number;
  minified: number;
  minificationSkipped?: boolean;
};

export type CSSStepDetails = {
  count: number;
  original: number;
  minified: number;
};

export type HTMLStepDetails = {
  original: number;
  optimized: number;
};

export type ImageStepDetails = {
  count: number;
  original: number;
  optimized: number;
};

export type PackageStepDetails = {
  filename: string;
  size: number;
};

// Step response type for frontend
export type OptimizationStep = {
  status: StepStatus;
  details?: JSStepDetails | CSSStepDetails | HTMLStepDetails | ImageStepDetails | PackageStepDetails;
  error?: string;
};

// Progress response type for frontend
export type OptimizationProgress = {
  jobId: number;
  status: string;
  error?: string;
  steps: {
    js: OptimizationStep;
    css: OptimizationStep;
    html: OptimizationStep;
    images?: OptimizationStep;
    package: OptimizationStep;
  };
};

// Result summary type for frontend
export type OptimizationResult = {
  totalReduction: number;
  requestsSaved: number;
  loadTimeImprovement: number;
  packageName: string;
  packageSize: number;
  downloadUrl: string;
};
