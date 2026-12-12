"use client";

import { PermissionDenied } from "@/components/ui/states";
import { KnowledgeManager } from "@/features/admin/knowledge-manager";
import { useAuthStore } from "@/stores/auth-store";

export default function AdminKnowledgePage() {
  const user = useAuthStore((state) => state.user);
  if (!user?.roles.includes("ADMIN")) return <PermissionDenied />;
  return <KnowledgeManager />;
}
