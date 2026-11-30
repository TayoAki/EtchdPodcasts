import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
export const articleCopy = z.object({
  title: text(150),
  description: text(320),
  sections: z.array(z.object({ heading: text(140), body: text(4000) })).min(2).max(6),
});
export type ArticleCopy = z.infer<typeof articleCopy>;

export type ArticleSource = { id: string; title: string; url: string; audio: string; audioKind?: "hls" };
export type BlogArticle = ArticleCopy & {
  path: string; category: string; sources: ArticleSource[]; published: string;
  reference?: { name: string; url: string };
};
