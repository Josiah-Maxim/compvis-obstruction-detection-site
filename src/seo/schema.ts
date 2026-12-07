// The seo.config.json schema. The SeoConfig types in ./types.ts are derived
// from it, so the validator and the types cannot drift apart.

import { z } from "zod";

export const pageOverrideSchema = z
  .object({
    title: z.string().min(1).optional(),
    description: z.string().min(1).optional(),
    social_image: z.string().min(1).optional(),
    indexing: z.enum(["index", "noindex", "inherit"]).optional(),
  })
  .strict();

export const localizedSiteSchema = z
  .object({
    name: z.string().min(1).optional(),
    default_title: z.string().min(1).optional(),
    title_template: z.string().optional(),
    description: z.string().min(1).optional(),
    default_social_image: z.string().optional(),
  })
  .strict();

export const seoConfigSchema = z
  .object({
    schema_version: z.literal(1),
    site: z
      .object({
        name: z.string().min(1),
        default_title: z.string().min(1),
        title_template: z.string().optional(),
        description: z.string().min(1),
        default_social_image: z.string().optional(),
        /** Pixel size of `default_social_image`; only emitted while the page uses that image. */
        default_social_image_size: z
          .object({ width: z.number().int().positive(), height: z.number().int().positive() })
          .strict()
          .optional(),
        logo: z.string().optional(),
        same_as: z.array(z.string().url()).optional(),
        twitter_handle: z.string().optional(),
        origin: z.string().optional(),
        /** Per-locale replacements for the site identity fields. */
        locales: z.record(z.string(), localizedSiteSchema).optional(),
      })
      .strict(),
    indexing: z.enum(["index", "noindex"]).default("index"),
    ai: z
      .object({
        search: z.boolean().default(true),
        ai_input: z.boolean().default(true),
        ai_train: z.boolean().default(false),
        llms_txt: z.boolean().default(false),
      })
      .strict()
      .default({ search: true, ai_input: true, ai_train: false, llms_txt: false }),
    route_overrides: z.record(z.string(), z.record(z.string(), pageOverrideSchema)).default({}),
  })
  .strict();
