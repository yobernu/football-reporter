import { z } from "zod";

export const articlesQuerySchema = z.object({
  category: z.string().max(60).optional(),
  team: z.string().max(80).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
});

export const articleSearchQuerySchema = articlesQuerySchema.extend({
  q: z.string().min(1).max(200),
});
