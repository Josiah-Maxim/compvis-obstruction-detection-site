// AI crawler groups used by robots.ts, keyed by the use the site owner
// controls in seo.config.json `ai`:
// - training: collect content to train models (follows ai.ai_train)
// - search: index content for AI search answers (follows ai.search)
// - user: fetch a page on behalf of a user prompt (follows ai.ai_input)

export const AI_CRAWLERS = {
  training: ["GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "meta-externalagent"],
  search: ["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"],
  user: ["ChatGPT-User", "Claude-User", "Perplexity-User"],
} as const;
