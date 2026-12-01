// When Shield is updated or reloaded, Chrome cuts off the copies of its scripts still running in tabs
// that were already open ("Extension context invalidated"). Those copies must stop quietly: the
// reloaded extension starts fresh copies as soon as the tab is reloaded.
import type { Message } from "../shared/messages";

export function alive(): boolean {
  try {
    return Boolean(chrome.runtime?.id);
  } catch {
    return false;
  }
}

const onOrphan: (() => void)[] = [];

/** Run cleanup (stop observers and timers) once this copy has been cut off. */
export function whenOrphaned(fn: () => void): void {
  onOrphan.push(fn);
}

function orphaned(): void {
  while (onOrphan.length) {
    try {
      onOrphan.shift()!();
    } catch {
      /* already gone */
    }
  }
}

/** sendMessage that never throws. Returns undefined if the extension can't be reached. */
export function sendSafe<T = unknown>(msg: Message): Promise<T | undefined> {
  if (!alive()) {
    orphaned();
    return Promise.resolve(undefined);
  }
  try {
    return (chrome.runtime.sendMessage(msg) as Promise<T>).catch(() => {
      if (!alive()) orphaned();
      return undefined;
    });
  } catch {
    orphaned();
    return Promise.resolve(undefined);
  }
}
