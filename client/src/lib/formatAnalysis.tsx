/**
 * Parses markdown-style **bold** text and converts it to React elements
 * Also ensures neat spacing and proper formatting
 */
export function parseAnalysis(text: string): React.ReactNode[] {
  if (!text) return [];

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  const regex = /\*\*(.+?)\*\*/g;
  let match;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    // Add text before the bold part
    if (match.index > lastIndex) {
      const beforeText = text.slice(lastIndex, match.index);
      parts.push(<span key={`text-${key++}`}>{beforeText}</span>);
    }

    // Add the bold part
    parts.push(
      <strong key={`bold-${key++}`} className="font-bold text-foreground">
        {match[1]}
      </strong>
    );

    lastIndex = regex.lastIndex;
  }

  // Add remaining text after last bold
  if (lastIndex < text.length) {
    parts.push(<span key={`text-${key++}`}>{text.slice(lastIndex)}</span>);
  }

  return parts;
}

/**
 * Component to render analysis text with proper formatting
 * - Parses **bold** markdown
 * - Adds neat paragraph spacing (double line breaks)
 * - Preserves single line breaks
 */
export function FormattedAnalysis({ 
  text, 
  className = "" 
}: { 
  text: string; 
  className?: string;
}) {
  if (!text) return null;

  // Split by double line breaks for paragraphs
  const paragraphs = text.split(/\n\n+/);

  return (
    <div className={className}>
      {paragraphs.map((paragraph, pIdx) => {
        // Split paragraph by single line breaks
        const lines = paragraph.trim().split(/\n/);
        
        return (
          <p 
            key={pIdx} 
            className={pIdx > 0 ? "mt-4" : ""}
          >
            {lines.map((line, lIdx) => (
              <span key={`${pIdx}-${lIdx}`}>
                {lIdx > 0 && <br />}
                {parseAnalysis(line)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
