import { AppState, type AppStateStatus } from 'react-native';
import type { MobileAppLifecycle } from '../protocol/types';

export function mapAppStateToLifecycle(state: AppStateStatus): MobileAppLifecycle {
  if (state === 'active') return 'active';
  if (state === 'inactive') return 'inactive';
  return 'background';
}

/**
 * Subscribes to iOS/Android `AppState` changes so camera streaming pauses
 * immediately when the app leaves the foreground (respecting OS restrictions).
 */
export function observeAppLifecycle(
  onChange: (lifecycle: MobileAppLifecycle) => void,
): () => void {
  onChange(mapAppStateToLifecycle(AppState.currentState));
  const sub = AppState.addEventListener('change', (nextState) => {
    onChange(mapAppStateToLifecycle(nextState));
  });
  return () => sub.remove();
}
