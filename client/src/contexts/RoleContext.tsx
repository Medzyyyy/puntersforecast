import { createContext, useContext, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import type { PostAsRole } from "@/components/RoleIdentityPicker";
import type { User } from "@shared/schema";

interface RoleContextValue {
  role: PostAsRole;
  setRole: (role: PostAsRole) => void;
}

const RoleContext = createContext<RoleContextValue>({
  role: "self",
  setRole: () => {},
});

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const [role, setRoleState] = useState<PostAsRole>("self");

  const { data: user } = useQuery<User>({
    queryKey: ["/api/auth/user"],
    retry: false,
  });

  useEffect(() => {
    if (!user) {
      setRoleState("self");
      return;
    }
    if (role === "admin" && !user.isAdmin) {
      setRoleState("self");
    } else if (role === "moderator" && !user.isModerator) {
      setRoleState("self");
    }
  }, [user, role]);

  const setRole = (newRole: PostAsRole) => {
    if (!user) {
      setRoleState("self");
      return;
    }
    if (newRole === "admin" && !user.isAdmin) return;
    if (newRole === "moderator" && !user.isModerator) return;
    setRoleState(newRole);
  };

  return (
    <RoleContext.Provider value={{ role, setRole }}>
      {children}
    </RoleContext.Provider>
  );
}

export function useRoleContext() {
  return useContext(RoleContext);
}
