/*
 * Adapted from pooka frontend/src/lib/utils.ts.
 * Copyright (c) 2026 pooka contributors. MIT License.
 */
import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: ["title", "heading", "body", "meta"] }] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
