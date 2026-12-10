import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  if (typeof window !== "undefined") {
    const host = window as Window & {
      $_TSR?: {
        buffer: Array<() => void>;
        router: { manifest: { routes: Record<string, unknown> }; matches: unknown[] };
      };
    };
    if (!host.$_TSR) {
      host.$_TSR = {
        buffer: [],
        router: { manifest: { routes: {} }, matches: [] },
      };
    }
  }

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60_000,
        gcTime: 30 * 60_000,
        refetchOnMount: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
