import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { userKeys } from "@/hooks/use-users";
import { verificationsService } from "@/services/verifications.service";
import { useAuthStore } from "@/stores/auth-store";
import type { VerificationSubmission } from "@/types/verification";

export const verificationKeys = { all: ["verifications"] as const };

export function useVerifications() {
  return useQuery({ queryKey: verificationKeys.all, queryFn: verificationsService.list });
}

export function useMyVerifications() {
  const user = useAuthStore((s) => s.user);
  const scope = user?.id || user?.email || "anon";
  return useQuery({
    queryKey: [...verificationKeys.all, "mine", scope],
    queryFn: verificationsService.listMine,
    enabled: Boolean(user),
  });
}

export function useVerificationSubmission() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: VerificationSubmission) => verificationsService.submit(input),
    onSuccess: () => client.invalidateQueries({ queryKey: [...verificationKeys.all, "mine"] }),
  });
}

export function useVerificationMutations() {
  const client = useQueryClient();
  const invalidate = () => {
    client.invalidateQueries({ queryKey: verificationKeys.all });
    client.invalidateQueries({ queryKey: userKeys.all });
  };
  return {
    approve: useMutation({ mutationFn: verificationsService.approve, onSuccess: invalidate }),
    reject: useMutation({ mutationFn: verificationsService.reject, onSuccess: invalidate }),
    requestChanges: useMutation({ mutationFn: verificationsService.requestChanges, onSuccess: invalidate }),
  };
}
