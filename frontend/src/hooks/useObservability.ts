import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { GuardStatus } from '../types/chat';
import type {
  GatewayEvent,
  GatewayStats,
  GatewayStatus,
  LangfuseStatus,
  RagStatus,
  SiemEvent,
  SiemStats,
  SiemStatus,
} from '../types/observability';

type ObservabilityState = {
  gatewayStatus: GatewayStatus | null;
  langfuseStatus: LangfuseStatus | null;
  siemStatus: SiemStatus | null;
  ragStatus: RagStatus | null;
  gatewayEvents: GatewayEvent[];
  gatewayStats: GatewayStats | null;
  siemEvents: SiemEvent[];
  siemStats: SiemStats | null;
  loading: boolean;
};

type RefreshOptions = {
  silent?: boolean;
  events?: boolean;
  force?: boolean;
};

const INITIAL: ObservabilityState = {
  gatewayStatus: null,
  langfuseStatus: null,
  siemStatus: null,
  ragStatus: null,
  gatewayEvents: [],
  gatewayStats: null,
  siemEvents: [],
  siemStats: null,
  loading: false,
};

// - Polling thích ứng: khi panel Gateway mở thì 5s/lần kèm events; khi chỉ mở chat thì 15s/lần.
// - Gộp status + events thành 1 request (`/api/observability/status?events=1`).
// - Background poll là silent (không bật spinner) và không chồng request nếu request trước chưa xong.
export function useObservability(active: boolean, gatewayOpen = false) {
  const [state, setState] = useState<ObservabilityState>(INITIAL);
  const inFlightRef = useRef(false);

  const refresh = useCallback(async ({ silent = false, events = true, force = false }: RefreshOptions = {}) => {
    if (inFlightRef.current && !force) return;
    inFlightRef.current = true;
    if (!silent) setState((s) => ({ ...s, loading: true }));
    try {
      const statusRes = await api.fetchObservabilityStatus({ includeEvents: events });
      setState((s) => ({
        ...s,
        loading: false,
        gatewayStatus: statusRes.gateway
          ? {
              ...statusRes.gateway,
              guardrail: statusRes.guardrail ?? statusRes.gateway.guardrail,
              stats: statusRes.stats ?? statusRes.gateway.stats,
            }
          : s.gatewayStatus,
        langfuseStatus: statusRes.langfuse ?? s.langfuseStatus,
        siemStatus: statusRes.siem ?? s.siemStatus,
        ragStatus: statusRes.rag ?? s.ragStatus,
        gatewayEvents: statusRes.gatewayEvents ?? s.gatewayEvents,
        gatewayStats: statusRes.stats ?? s.gatewayStats,
        siemEvents: statusRes.siemEvents ?? s.siemEvents,
        siemStats: statusRes.siemStats ?? s.siemStats,
      }));
    } catch {
      setState((s) => ({ ...s, loading: false }));
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  const applyGateway = useCallback((gateway: GatewayStatus, guardrail?: GuardStatus) => {
    setState((s) => ({
      ...s,
      gatewayStatus: {
        ...gateway,
        guardrail: guardrail ?? gateway.guardrail,
        stats: s.gatewayStats ?? gateway.stats,
      },
    }));
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: number | undefined;
    let first = true;

    const tick = async () => {
      // Tab đang ẩn: bỏ qua lượt poll (sẽ làm mới ngay khi người dùng quay lại tab).
      if (first || !document.hidden) await refresh({ silent: !first, events: gatewayOpen });
      first = false;
      if (cancelled) return;
      timer = window.setTimeout(() => void tick(), gatewayOpen ? 5000 : 15000);
    };
    void tick();

    const onVisibility = () => {
      if (!document.hidden && !cancelled) void refresh({ silent: true, events: gatewayOpen });
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, gatewayOpen, refresh]);

  return { ...state, refresh, applyGateway };
}
