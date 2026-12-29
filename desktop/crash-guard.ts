/**
 * Node reports data that arrives on a connection it already closed as an
 * invalid error code, which would show as a crash. The data belongs to a
 * request nobody is waiting for, so there is nothing to handle.
 */
export const lateNetworkData = (error: unknown) => {
  const e = error as NodeJS.ErrnoException | undefined;
  return e?.code === "ERR_OUT_OF_RANGE" && /\bonStreamRead\b/.test(e.stack || "") && /\bgetSystemErrorName\b|\bErrnoException\b/.test(e.stack || "");
};
/** Everything else is still shown, the way Electron does by itself. */
export function guardAgainstLateData(show: (title: string, detail: string) => void) {
  process.on("uncaughtException", (error) => {
    if (lateNetworkData(error)) return;
    show("A JavaScript error occurred in the main process", "Uncaught Exception:\n" + (error?.stack || String(error)));
  });
}
