"use client";

// Starts Enter analytics after hydration, during idle time, so tracking never
// competes with first render and never runs during the static build.

import { useEffect } from "react";
import { bootstrapGeneratedSiteAnalytics } from "@/analytics";

export function EnterAnalytics() {
  useEffect(() => {
    const start = () => void bootstrapGeneratedSiteAnalytics();
    if ("requestIdleCallback" in window) {
      const handle = window.requestIdleCallback(start, { timeout: 3000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = setTimeout(start, 1);
    return () => clearTimeout(timer);
  }, []);

  return null;
}
