import type { NextConfig } from "next";

type ConfigFactory = (phase: string, context: { defaultConfig: NextConfig }) => NextConfig | Promise<NextConfig>;

export declare function withEnter(config?: NextConfig | ConfigFactory): ConfigFactory;
export declare function siteEnvironment(phase: string): "development" | "preview" | "production";
