import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface GuestUsernameModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (username: string) => void;
}

// Basic client-side profanity check (server has comprehensive list)
const containsBadWords = (text: string): boolean => {
  const lowerText = text.toLowerCase();
  const badWords = ['fuck', 'shit', 'bitch', 'bastard', 'cunt', 'nigger', 'nigga', 'retard', 'whore', 'nazi', 'hitler', 'damn', 'dick', 'cock', 'piss', 'slut', 'fag', 'ass', 'rape', 'kill'];
  return badWords.some(word => lowerText.includes(word));
};

export function GuestUsernameModal({ isOpen, onClose, onSubmit }: GuestUsernameModalProps) {
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    const trimmedUsername = username.trim();
    
    if (!trimmedUsername) {
      setError("Username is required");
      return;
    }
    
    if (trimmedUsername.length < 2) {
      setError("Username must be at least 2 characters");
      return;
    }
    
    if (trimmedUsername.length > 20) {
      setError("Username must be less than 20 characters");
      return;
    }
    
    if (!/^[a-zA-Z0-9_-]+$/.test(trimmedUsername)) {
      setError("Username can only contain letters, numbers, dashes, and underscores");
      return;
    }
    
    if (containsBadWords(trimmedUsername)) {
      setError("Username contains inappropriate language");
      return;
    }
    
    onSubmit(trimmedUsername);
    setUsername("");
    setError("");
  };

  const handleClose = () => {
    setUsername("");
    setError("");
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md" data-testid="modal-guest-username">
        <DialogHeader>
          <DialogTitle>Choose a username</DialogTitle>
          <DialogDescription>
            Enter a username to join the chat as a guest
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="guest-username">Username</Label>
              <Input
                id="guest-username"
                data-testid="input-guest-username"
                placeholder="Enter username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setError("");
                }}
                autoFocus
                maxLength={20}
              />
              {error && (
                <p className="text-sm text-destructive" data-testid="text-username-error">
                  {error}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={handleClose} data-testid="button-cancel-guest">
              Cancel
            </Button>
            <Button type="submit" data-testid="button-submit-guest-username">
              Join Chat
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
