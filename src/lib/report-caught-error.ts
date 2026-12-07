export function reportCaughtError(error: unknown, info?: unknown) {
  console.error("Caught error:", error, info);
}
