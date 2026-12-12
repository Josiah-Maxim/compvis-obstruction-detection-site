// JSON.parse validates syntax; this pass preserves the host's exact-key contract
// instead of silently accepting a later duplicate object property.
export function parseStrictJson(text, label) {
  if (typeof text !== "string") text = new TextDecoder("utf-8", { fatal: true }).decode(text);
  const value = JSON.parse(text);
  const stack = [];
  const tokens = /"(?:\\[\s\S]|[^"\\])*"|[{}[\]:,]/g;
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    if (token === "{" || token === "[") {
      if (stack.length >= 256) throw new Error(`${label}: JSON nesting exceeds the limit`);
      stack.push({ object: token === "{", keys: new Set(), key: token === "{" });
      continue;
    }
    if (token === "}" || token === "]") {
      stack.pop();
      continue;
    }
    const current = stack.at(-1);
    if (!current?.object) continue;
    if (token === ":") current.key = false;
    else if (token === ",") current.key = true;
    else if (token.startsWith('"') && current.key) {
      const key = JSON.parse(token);
      if (current.keys.has(key)) throw new Error(`${label}: duplicate JSON field`);
      current.keys.add(key);
    }
  }
  return value;
}
