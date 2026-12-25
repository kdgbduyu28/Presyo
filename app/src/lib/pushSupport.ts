// Can this browser show notifications? Pure (no RN imports) so it runs under node --test.

export type PushSupport = 'yes' | 'install' | 'no';

export type BrowserFacts = {
  userAgent: string; touchPoints: number; standalone: boolean;
  /** has service workers, PushManager and Notification */
  hasPush: boolean;
};

/** 'install' = an iPhone or iPad in a browser tab: iOS only offers push to sites on the Home Screen. */
export function pushSupport({ userAgent, touchPoints, standalone, hasPush }: BrowserFacts): PushSupport {
  // iPads say they are Macs; Macs have no touch screen.
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  if (ios && !standalone) return 'install';
  return hasPush ? 'yes' : 'no';
}
