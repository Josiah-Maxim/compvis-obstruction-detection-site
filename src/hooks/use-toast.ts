"use client";
import * as React from "react";

export interface ToastProps {
  id?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  variant?: "default" | "destructive";
  className?: string;
  children?: React.ReactNode;
}

export type ToastActionElement = React.ReactElement;

type ToasterToast = ToastProps & {
  id: string;
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: ToastActionElement;
};

let count = 0;
function genId() {
  count = (count + 1) % Number.MAX_SAFE_INTEGER;
  return count.toString();
}

const listeners: Array<(state: ToasterToast[]) => void> = [];
let memoryState: ToasterToast[] = [];

function notify() {
  listeners.forEach((l) => l([...memoryState]));
}

export function toast(props: Omit<ToasterToast, "id">) {
  const id = genId();
  const dismiss = () => {
    memoryState = memoryState.filter((t) => t.id !== id);
    notify();
  };
  memoryState = [{ ...props, id, open: true, onOpenChange: (o) => !o && dismiss() }, ...memoryState].slice(0, 3);
  notify();
  return { id, dismiss, update: (p: Partial<ToasterToast>) => {
    memoryState = memoryState.map((t) => (t.id === id ? { ...t, ...p } : t));
    notify();
  }};
}

export function useToast() {
  const [toasts, setToasts] = React.useState<ToasterToast[]>(memoryState);
  React.useEffect(() => {
    listeners.push(setToasts);
    return () => {
      const idx = listeners.indexOf(setToasts);
      if (idx > -1) listeners.splice(idx, 1);
    };
  }, []);
  return {
    toasts,
    toast,
    dismiss: (toastId?: string) => {
      memoryState = toastId ? memoryState.filter((t) => t.id !== toastId) : [];
      notify();
    },
  };
}
