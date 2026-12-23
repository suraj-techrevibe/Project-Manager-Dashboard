/**
 * Resolves when a manual sync is finished: either its own request answers, or the server's
 * "last synced" time moves (the sync completed but this request is still hanging).
 * Rejects only if the request fails before that.
 */
export async function awaitSync(
  run: () => Promise<unknown>,
  lastSyncedAt: () => Promise<string | null>,
  everyMs = 10_000,
): Promise<void> {
  // undefined = couldn't read the starting time, so only the request itself can finish this.
  const before = await lastSyncedAt().catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  const moved = new Promise<void>((resolve) => {
    const check = () => {
      timer = setTimeout(async () => {
        const now = await lastSyncedAt().catch(() => null);
        if (done) return;
        if (before !== undefined && now && now !== before) resolve();
        else check();
      }, everyMs);
    };
    check();
  });
  try {
    await Promise.race([run(), moved]);
  } finally {
    done = true;
    clearTimeout(timer);
  }
}
