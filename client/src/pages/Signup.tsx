import { useEffect } from "react";
import { useLocation } from "wouter";
import { useAuthModal } from "@/contexts/AuthModalContext";

export default function Signup() {
  const [, navigate] = useLocation();
  const { showSignupModal } = useAuthModal();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const refCode = params.get("ref") || "";
    // Navigate first, then open modal after the route has settled
    navigate("/");
    const timer = setTimeout(() => {
      showSignupModal(refCode);
    }, 50);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
