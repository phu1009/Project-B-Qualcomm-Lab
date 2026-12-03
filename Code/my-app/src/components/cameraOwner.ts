import { useEffect, useId, useSyncExternalStore } from 'react';

// Only one scanner may render a camera at a time. Two mounted camera views (for
// example the borrow tab and the return modal) fight over the device camera and
// one of them shows black. The most recent scanner that asks for the camera owns it.
let owner: string | null = null;
const claims: string[] = [];
const listeners = new Set<() => void>();

const publish = () => {
  owner = claims.at(-1) ?? null;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// Returns true while this component may render its camera. `wants` should be
// false whenever the screen is unfocused, backgrounded or not scanning.
export function useCameraOwnership(wants: boolean): boolean {
  const id = useId();
  useEffect(() => {
    if (!wants) return;
    claims.push(id);
    publish();
    return () => {
      const index = claims.lastIndexOf(id);
      if (index >= 0) claims.splice(index, 1);
      publish();
    };
  }, [id, wants]);
  const current = useSyncExternalStore(subscribe, () => owner, () => owner);
  return wants && current === id;
}
