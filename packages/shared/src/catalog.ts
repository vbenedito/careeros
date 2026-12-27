/**
 * Problem catalog (specs/v2/01-diagnosis.md DGN-15..17, DATA-19): the constants the database
 * repeats and the schemas of the input of the manual build script (scripts/catalog/).
 * This file imports only `zod` so a Node script can load it directly.
 */
import { z } from "zod";

export const CATALOG_DIFFICULTIES = ["Easy", "Medium", "Hard"] as const;
export type CatalogDifficulty = (typeof CATALOG_DIFFICULTIES)[number];
export const CATALOG_TOPIC_NAME_MAX = 60;

/** One question of LeetCode's public list. Only the fields DGN-15 stores; anything else is dropped. */
export const LeetCodeQuestionSchema = z.object({
  questionFrontendId: z.string().regex(/^[1-9]\d{0,8}$/),
  titleSlug: z.string(),
  difficulty: z.enum(CATALOG_DIFFICULTIES),
  isPaidOnly: z.boolean(),
  topicTags: z.array(z.object({ name: z.string(), slug: z.string() })),
});
export type LeetCodeQuestion = z.infer<typeof LeetCodeQuestionSchema>;

/** One reply of the list query. GraphQL `errors` in a 200 reply fail the parse (fail closed). */
export const LeetCodeQuestionPageSchema = z.object({
  errors: z.undefined().optional(),
  data: z.object({
    questionList: z.object({
      totalNum: z.number().int().positive(),
      data: z.array(LeetCodeQuestionSchema),
    }),
  }),
});
