import { useCallback } from "react";
import { useRoleContext } from "@/contexts/RoleContext";
import type { PostAsRole } from "@/components/RoleIdentityPicker";

export function useSessionRole(): [PostAsRole, (role: PostAsRole) => void] {
  const { role, setRole } = useRoleContext();

  const handleSet = useCallback((newRole: PostAsRole) => {
    setRole(newRole);
  }, [setRole]);

  return [role, handleSet];
}
