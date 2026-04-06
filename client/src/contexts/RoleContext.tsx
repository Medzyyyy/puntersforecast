import { createContext, useContext, useState, useEffect } from "react";
import type { PostAsRole } from "@/components/RoleIdentityPicker";
import { useAuth } from "@/hooks/useAuth";

interface RoleContextValue {
  role: PostAsRole;
  setRole: (role: PostAsRole) => void;
  isAnalyst: boolean;
}

const RoleContext = createContext<RoleContextValue>({
  role: "self",
  setRole: () => {},
  isAnalyst: false,
});

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const [role, setRoleState] = useState<PostAsRole>("self");
  const { user, isAdmin, isModerator, isAnalyst } = useAuth();

  useEffect(() => {
    if (!user) {
      setRoleState("self");
      return;
    }
    if (role === "admin" && !isAdmin) {
      setRoleState("self");
    } else if (role === "moderator" && !isModerator) {
      setRoleState("self");
    }
  }, [user, isAdmin, isModerator, role]);

  const setRole = (newRole: PostAsRole) => {
    if (!user) {
      setRoleState("self");
      return;
    }
    if (newRole === "admin" && !isAdmin) return;
    if (newRole === "moderator" && !isModerator) return;
    setRoleState(newRole);
  };

  return (
    <RoleContext.Provider value={{ role, setRole, isAnalyst }}>
      {children}
    </RoleContext.Provider>
  );
}

export function useRoleContext() {
  return useContext(RoleContext);
}
