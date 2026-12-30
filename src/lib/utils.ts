import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** shadcn/ui 標準のクラス名マージ helper */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
