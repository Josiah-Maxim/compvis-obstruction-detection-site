import assert from "node:assert/strict";
import { test } from "node:test";
import {
  missingProductionOrigin,
  resolveSiteOrigin,
  siteEnvironment,
  siteIndexingReasons,
} from "./site-env.mjs";

test("preview builds without an origin stay non-indexable and build safely", () => {
  const env = { ENTER_SITE_ENV: "preview" };
  const { origin, source } = resolveSiteOrigin({ env });

  assert.equal(origin, null);
  assert.equal(source, null);
  assert.deepEqual(
    siteIndexingReasons({
      environment: siteEnvironment(env),
      origin,
      indexing: "index",
    }),
    ["environment:preview", "origin:unknown"],
  );
  assert.equal(
    missingProductionOrigin({ environment: "preview", origin, indexing: "index" }),
    null,
  );
});

test("indexable production builds require a configured origin", () => {
  const error = missingProductionOrigin({
    environment: "production",
    origin: null,
    indexing: "index",
  });

  assert.ok(error);
  assert.match(error, /Set ENTER_SITE_ORIGIN/);
});

test("a deliberately noindex production build may omit its origin", () => {
  assert.equal(
    missingProductionOrigin({
      environment: "production",
      origin: null,
      indexing: "noindex",
    }),
    null,
  );
});
