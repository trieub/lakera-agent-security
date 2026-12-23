import { useEffect, useState } from 'react';
import { fetchPocConnections } from '../lib/pocApi';
import type { PocConnections } from '../types/poc';

/** `undefined` until the first answer, `null` when the check itself failed. */
type Connections = PocConnections | null | undefined;

// The last answer stays on screen while the overview checks again, so the row does not flicker.
let last: Connections;

/** Checks LiteLLM, the MCP servers, RAG and the trace systems each time the overview opens, apart from the catalog, because it can take seconds. */
export function usePocConnections() {
  const [connections, setConnections] = useState(last);
  useEffect(() => {
    const controller = new AbortController();
    const settle = (value: Connections) => {
      if (controller.signal.aborted) return;
      last = value;
      setConnections(value);
    };
    fetchPocConnections(controller.signal).then(settle, () => settle(null));
    return () => controller.abort();
  }, []);
  return connections;
}
