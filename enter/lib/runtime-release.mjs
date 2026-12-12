export function runtimeRelease(env = process.env) {
  const releaseId = env.ENTER_RELEASE_ID;
  const assetPrefix = env.ENTER_ASSET_PREFIX;
  if (releaseId === undefined && assetPrefix === undefined) return { release_id: null, asset_prefix: null };
  if (typeof releaseId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(releaseId) || assetPrefix !== `/_enter/assets/${releaseId}`) {
    throw new Error("Server release assets require a bounded opaque ENTER_RELEASE_ID and exactly ENTER_ASSET_PREFIX=/_enter/assets/<releaseID>");
  }
  return { release_id: releaseId, asset_prefix: assetPrefix };
}
