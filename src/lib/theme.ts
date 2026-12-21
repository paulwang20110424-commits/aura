import type { AccentPreset, ThemeMode } from '@/types/aura';

export function applyTheme(theme: ThemeMode, accent: AccentPreset, reduceMotion: boolean) {
  const root = document.documentElement;
  if (theme === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', theme);
  }
  root.setAttribute('data-accent', accent);
  root.classList.toggle('aura-motion-enabled', !reduceMotion);
}

export function watchSystemColorScheme(onChange: (isDark: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = (event: MediaQueryListEvent) => onChange(event.matches);
  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}
