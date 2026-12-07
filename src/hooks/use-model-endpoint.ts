"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "kopal-kopal.model-endpoint";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

const getSnapshot = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
};
const getServerSnapshot = () => "";

/** The visitor's own model endpoint, stored locally in the browser. */
export function useModelEndpoint() {
  const endpoint = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const saveEndpoint = useCallback((value: string) => {
    const trimmed = value.trim();
    try {
      if (trimmed) window.localStorage.setItem(STORAGE_KEY, trimmed);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // The app still works for this tab when storage is unavailable.
    }
    listeners.forEach((listener) => listener());
  }, []);

  return { endpoint, saveEndpoint };
}
