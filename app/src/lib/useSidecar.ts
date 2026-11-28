import { useCallback, useEffect, useState } from "react";
import { appStatus, rpc, toAppError, type AppError, type AppStatus, type Capabilities } from "./rpc";

export type SidecarView = {
  state: "starting" | "ready" | "failed";
  error: AppError | null;
  capabilities: Capabilities | null;
  status: AppStatus | null;
  retry: () => void;
};

/** The first `capabilities` call starts the sidecar and opens the keyset store. */
export function useSidecar(): SidecarView {
  const [view, setView] = useState<Omit<SidecarView, "retry">>({
    state: "starting",
    error: null,
    capabilities: null,
    status: null,
  });

  const connect = useCallback(async () => {
    setView((previous) => ({ ...previous, state: "starting", error: null }));
    try {
      const capabilities = await rpc("capabilities", {});
      setView({ state: "ready", error: null, capabilities, status: await appStatus() });
    } catch (error) {
      const status = await appStatus().catch(() => null);
      setView({ state: "failed", error: toAppError(error), capabilities: null, status });
    }
  }, []);

  useEffect(() => {
    void connect();
  }, [connect]);

  return { ...view, retry: () => void connect() };
}
