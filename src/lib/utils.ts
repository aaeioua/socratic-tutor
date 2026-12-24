import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** Joins class names. A later one wins over an earlier one it clashes with. */
export function cn(...classes: ClassValue[]) {
  return twMerge(clsx(classes));
}
