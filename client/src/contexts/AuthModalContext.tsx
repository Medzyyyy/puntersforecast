import { createContext, useContext, useState, type ReactNode } from "react";

interface AuthModalContextType {
  showLoginModal: () => void;
  hideLoginModal: () => void;
  isLoginModalOpen: boolean;
}

const AuthModalContext = createContext<AuthModalContextType | undefined>(undefined);

export function AuthModalProvider({ children }: { children: ReactNode }) {
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);

  const showLoginModal = () => setIsLoginModalOpen(true);
  const hideLoginModal = () => setIsLoginModalOpen(false);

  return (
    <AuthModalContext.Provider
      value={{
        showLoginModal,
        hideLoginModal,
        isLoginModalOpen,
      }}
    >
      {children}
    </AuthModalContext.Provider>
  );
}

export function useAuthModal() {
  const context = useContext(AuthModalContext);
  if (!context) {
    throw new Error("useAuthModal must be used within AuthModalProvider");
  }
  return context;
}
