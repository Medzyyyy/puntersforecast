import { useState, useCallback } from "react";
import type { PostAsRole } from "@/components/RoleIdentityPicker";

const SESSION_KEY = "punters_post_as_role";

function readFromSession(): PostAsRole {
  try {
    const stored = sessionStorage.getItem(SESSION_KEY);
    if (stored === "admin" || stored === "moderator") return stored;
  } catch {
    // sessionStorage unavailable
  }
  return "self";
}

function writeToSession(role: PostAsRole): void {
  try {
    if (role === "self") {
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, role);
    }
  } catch {
    // sessionStorage unavailable
  }
}

export function useSessionRole(): [PostAsRole, (role: PostAsRole) => void] {
  const [role, setRoleState] = useState<PostAsRole>(readFromSession);

  const setRole = useCallback((newRole: PostAsRole) => {
    writeToSession(newRole);
    setRoleState(newRole);
  }, []);

  return [role, setRole];
}
