import { createContext, useContext, useState, type ReactNode } from "react";

interface AuthModalContextType {
  showLoginModal: () => void;
  hideLoginModal: () => void;
  isLoginModalOpen: boolean;
  showSignupModal: (referralCode?: string) => void;
  hideSignupModal: () => void;
  isSignupModalOpen: boolean;
  signupModalReferralCode: string;
  returnTo: string | null;
  setReturnTo: (path: string | null) => void;
}

const AuthModalContext = createContext<AuthModalContextType | undefined>(undefined);

export function AuthModalProvider({ children }: { children: ReactNode }) {
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isSignupModalOpen, setIsSignupModalOpen] = useState(false);
  const [signupModalReferralCode, setSignupModalReferralCode] = useState("");
  const [returnTo, setReturnTo] = useState<string | null>(null);

  const showLoginModal = () => {
    setIsSignupModalOpen(false);
    setIsLoginModalOpen(true);
  };

  const hideLoginModal = () => setIsLoginModalOpen(false);

  const showSignupModal = (referralCode = "") => {
    setIsLoginModalOpen(false);
    setSignupModalReferralCode(referralCode);
    setIsSignupModalOpen(true);
  };

  const hideSignupModal = () => {
    setIsSignupModalOpen(false);
    setSignupModalReferralCode("");
  };

  return (
    <AuthModalContext.Provider
      value={{
        showLoginModal,
        hideLoginModal,
        isLoginModalOpen,
        showSignupModal,
        hideSignupModal,
        isSignupModalOpen,
        signupModalReferralCode,
        returnTo,
        setReturnTo,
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
