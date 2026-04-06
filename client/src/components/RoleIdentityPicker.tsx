import { ChevronDown, Shield, ShieldCheck, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type PostAsRole = "self" | "admin" | "moderator";

interface RoleIdentityPickerProps {
  currentRole: PostAsRole;
  onChange: (role: PostAsRole) => void;
  username: string;
  isAdmin: boolean;
  isModerator: boolean;
}

export function RoleIdentityPicker({
  currentRole,
  onChange,
  username,
  isAdmin,
  isModerator,
}: RoleIdentityPickerProps) {
  if (!isAdmin && !isModerator) return null;

  const displayLabel =
    currentRole === "admin"
      ? "Admin"
      : currentRole === "moderator"
      ? "Moderator"
      : username;

  const Icon =
    currentRole === "admin"
      ? ShieldCheck
      : currentRole === "moderator"
      ? Shield
      : User;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="font-mono text-xs gap-1.5 h-7"
          data-testid="button-role-picker"
        >
          <Icon className="w-3 h-3" />
          <span>Posting as: <span className="font-bold">{displayLabel}</span></span>
          <ChevronDown className="w-3 h-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="font-mono text-xs w-44">
        <DropdownMenuItem
          onClick={() => onChange("self")}
          className="gap-2 cursor-pointer"
          data-testid="role-option-self"
        >
          <User className="w-3 h-3" />
          <span>{username}</span>
          {currentRole === "self" && <span className="ml-auto text-muted-foreground">✓</span>}
        </DropdownMenuItem>
        {isModerator && (
          <DropdownMenuItem
            onClick={() => onChange("moderator")}
            className="gap-2 cursor-pointer"
            data-testid="role-option-moderator"
          >
            <Shield className="w-3 h-3" />
            <span>Moderator</span>
            {currentRole === "moderator" && <span className="ml-auto text-muted-foreground">✓</span>}
          </DropdownMenuItem>
        )}
        {isAdmin && (
          <DropdownMenuItem
            onClick={() => onChange("admin")}
            className="gap-2 cursor-pointer"
            data-testid="role-option-admin"
          >
            <ShieldCheck className="w-3 h-3" />
            <span>Admin</span>
            {currentRole === "admin" && <span className="ml-auto text-muted-foreground">✓</span>}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RoleBadge({ role }: { role: string | null | undefined }) {
  if (!role) return null;
  if (role === "admin") {
    return (
      <span
        className="font-mono text-[10px] font-bold px-1 py-0.5 bg-red-600 text-white uppercase tracking-wider"
        data-testid="badge-admin-role"
      >
        ADMIN
      </span>
    );
  }
  if (role === "moderator") {
    return (
      <span
        className="font-mono text-[10px] font-bold px-1 py-0.5 bg-blue-600 text-white uppercase tracking-wider"
        data-testid="badge-mod-role"
      >
        MOD
      </span>
    );
  }
  if (role === "analyst") {
    return (
      <span
        className="font-mono text-[10px] font-bold px-1 py-0.5 bg-amber-600 text-white uppercase tracking-wider"
        data-testid="badge-analyst-role"
      >
        ANALYST
      </span>
    );
  }
  return null;
}
