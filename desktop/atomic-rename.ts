import { rename } from "node:fs/promises";

// On Windows, antivirus scanners, the search indexer and OneDrive briefly hold
// files open, which makes replacing a file fail with EPERM, EACCES or EBUSY even
// though nothing is wrong. Retrying for a moment keeps saves from being lost.
const transient = new Set(["EPERM", "EACCES", "EBUSY"]);

export async function renameWithRetry(
  from: string,
  to: string,
  { attempts = 8, delayMs = 25, move = rename }: { attempts?: number; delayMs?: number; move?: (from: string, to: string) => Promise<void> } = {},
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await move(from, to);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (!code || !transient.has(code) || attempt >= attempts) throw e;
      await new Promise((resolve) => setTimeout(resolve, delayMs * 2 ** (attempt - 1)));
    }
  }
}
