import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatShortcutDisplay(accelerator: string, isMac: boolean): string {
  return accelerator
    .split('+')
    .map((part) => {
      const lower = part.trim().toLowerCase();
      if (lower === 'commandorcontrol' || lower === 'cmdorctrl') {
        return isMac ? '⌘' : 'Ctrl';
      }
      if (lower === 'super' || lower === 'command' || lower === 'cmd') {
        return isMac ? '⌘' : 'Super';
      }
      if (lower === 'control' || lower === 'ctrl') {
        return isMac ? '⌃' : 'Ctrl';
      }
      if (lower === 'alt' || lower === 'option') {
        return isMac ? '⌥' : 'Alt';
      }
      if (lower === 'shift') {
        return isMac ? '⇧' : 'Shift';
      }
      return part.trim();
    })
    .join(isMac ? '' : '+');
}
