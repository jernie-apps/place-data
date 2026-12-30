/** Runs `work` for each item, at most `limit` at the same time. */
export async function forEach<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  const queue = items.values();
  await Promise.all(Array.from({length: limit}, async () => {
    for (const item of queue) await work(item);
  }));
}
