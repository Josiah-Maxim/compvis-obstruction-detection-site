export function encodeUnicodePath(pathname) {
  return pathname.replace(/[^\x00-\x7f]/gu, character => encodeURIComponent(character));
}

// The build inventory can contain Unicode filenames or their canonical UTF-8 URL spelling.
// Only non-ASCII characters are encoded. ASCII escapes must never introduce another path.
export function canonicalAuditPath(pathname) {
  const invalid = () => Object.assign(new Error("Audit route must be a concrete, canonical URL path"), { code: "AUDIT_TARGET_INVALID" });
  if (typeof pathname !== "string" || !pathname.startsWith("/") || pathname.includes("//")) throw invalid();
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { throw invalid(); }
  if (/[?#\[\]\\\s\p{C}]/u.test(decoded) || decoded.split("/").some(part => part === "." || part === "..")) throw invalid();
  const encoded = encodeUnicodePath(decoded);
  if ((pathname.includes("%") && pathname !== encoded) || Buffer.byteLength(encoded) > 2048 ||
      new URL("http://127.0.0.1" + encoded).pathname !== encoded) throw invalid();
  return encoded;
}
