export type RenderPolicy = {
  schema_version: 1;
  deployment: "static" | "server";
  visibility: "public" | "private" | "mixed";
  seo: boolean;
  reason: string;
  routes: {
    path: string;
    rendering: "ssg" | "ssr" | "csr";
    seo: boolean;
    access: "public" | "authenticated";
    freshness: { mode: "build" | "request" | "client" | "revalidate"; max_age_seconds?: number };
    reason: string;
  }[];
};
export declare function routeKey(value: string): string;
export declare function pathMatches(pattern: string, pathname: string): boolean;
export declare function matchingRoutes(policy: RenderPolicy | null | undefined, pathname: string): RenderPolicy["routes"];
export declare function renderPolicyAllowsSeo(policy: RenderPolicy | null | undefined, pathname: string): boolean;

export declare function routeIndexingReasons(route: { access?: string; indexing?: string }, override?: { indexing?: string }): string[];
