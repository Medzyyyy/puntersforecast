import { useState } from "react";
import { Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface CodeBlockProps {
  code: string;
  language?: "bash" | "json" | "typescript" | "javascript";
  title?: string;
  className?: string;
}

export function CodeBlock({ code, language, title, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  function handleCopy() {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className={cn("relative bg-zinc-950 rounded-md overflow-hidden", className)}>
      {title && (
        <div className="flex items-center justify-between px-4 py-2 border-b border-zinc-800">
          <span className="text-xs text-zinc-400 font-mono">{title}</span>
          {language && (
            <span className="text-xs text-zinc-600 font-mono uppercase">{language}</span>
          )}
        </div>
      )}
      <div className="relative">
        <pre className="p-4 overflow-x-auto text-sm font-mono text-zinc-200 leading-relaxed whitespace-pre-wrap break-words">
          <code>{code}</code>
        </pre>
        <Button
          size="icon"
          variant="ghost"
          onClick={handleCopy}
          className="absolute top-2 right-2 h-7 w-7 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
          aria-label="Copy code"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
}
