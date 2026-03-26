import { useEffect } from "react";
import { useLocation } from "wouter";
import { useAuthModal } from "@/contexts/AuthModalContext";

export default function Signup() {
  const [, navigate] = useLocation();
  const { showSignupModal } = useAuthModal();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const refCode = params.get("ref") || "";
    navigate("/");
    showSignupModal(refCode);
  }, []);

  return null;
}
