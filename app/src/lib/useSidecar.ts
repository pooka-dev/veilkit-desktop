import { useCallback, useEffect, useRef, useState } from "react";
import { appStatus, rpc, toAppError, type AppError, type AppStatus, type Capabilities } from "./rpc";

export type SidecarView = {
  state: "starting" | "ready" | "failed";
  error: AppError | null;
  capabilities: Capabilities | null;
  status: AppStatus | null;
  retry: () => void;
  refreshCapabilities: () => Promise<Capabilities>;
};

/** The first `capabilities` call starts the sidecar and opens the keyset store. */
export function useSidecar(): SidecarView {
  const [view, setView] = useState<Omit<SidecarView, "retry" | "refreshCapabilities">>({
    state: "starting",
    error: null,
    capabilities: null,
    status: null,
  });
  const connecting = useRef(false);

  const refreshCapabilities = useCallback(async () => {
    const capabilities = await rpc("capabilities", {});
    setView((previous) => previous.state === "ready" ? { ...previous, capabilities } : previous);
    return capabilities;
  }, []);

  const connect = useCallback(async () => {
    if (connecting.current) return;
    connecting.current = true;
    setView((previous) => ({ ...previous, state: "starting", error: null }));
    try {
      const capabilities = await refreshCapabilities();
      setView({ state: "ready", error: null, capabilities, status: await appStatus() });
    } catch (error) {
      const status = await appStatus().catch(() => null);
      setView({ state: "failed", error: toAppError(error), capabilities: null, status });
    } finally {
      connecting.current = false;
    }
  }, [refreshCapabilities]);

  useEffect(() => {
    void connect();
  }, [connect]);

  return { ...view, retry: connect, refreshCapabilities };
}
