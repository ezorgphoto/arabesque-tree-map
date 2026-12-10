import { createFileRoute, Navigate } from "@tanstack/react-router";

export const Route = createFileRoute("/recruitment")({
  component: () => <Navigate to="/employees" />,
});
