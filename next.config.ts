import type { NextConfig } from "next";
import { withEnter } from "./enter/next.mjs";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
};

export default withEnter(nextConfig);
