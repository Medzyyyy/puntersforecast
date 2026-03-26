import { createContext, useContext, useState } from "react";
import type { PostAsRole } from "@/components/RoleIdentityPicker";

interface RoleContextValue {
  role: PostAsRole;
  setRole: (role: PostAsRole) => void;
}

const RoleContext = createContext<RoleContextValue>({
  role: "self",
  setRole: () => {},
});

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const [role, setRole] = useState<PostAsRole>("self");
  return (
    <RoleContext.Provider value={{ role, setRole }}>
      {children}
    </RoleContext.Provider>
  );
}

export function useRoleContext() {
  return useContext(RoleContext);
}
