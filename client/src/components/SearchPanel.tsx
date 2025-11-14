import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { RankTag } from "./RankTag";
import { Link } from "wouter";
import { Search } from "lucide-react";
import { getStarsProgress, normalizeRank } from "@shared/ranks";

interface SearchResult {
  id: string;
  username: string;
  rank: string;
  stars: number;
  achievements: string[];
}

export function SearchPanel() {
  const [query, setQuery] = useState("");

  const { data: results, isLoading } = useQuery<SearchResult[]>({
    queryKey: [`/api/users/search?q=${encodeURIComponent(query)}`],
    enabled: query.length > 0,
  });

  return (
    <div className="flex flex-col gap-4 pt-6">
      <h2 className="text-xl font-mono font-bold">Search Users</h2>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          type="text"
          placeholder="Search by username..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-10"
          data-testid="input-search"
        />
      </div>

      <div className="flex flex-col gap-2">
        {isLoading && (
          <div className="text-sm text-muted-foreground p-4 text-center">
            Searching...
          </div>
        )}

        {!isLoading && results && results.length === 0 && query && (
          <div className="text-sm text-muted-foreground p-4 text-center">
            No users found
          </div>
        )}

        {results?.map((user) => (
          <Link key={user.id} href={`/profile/${user.id}`}>
            <div
              className="flex items-center justify-between p-3 border border-border hover-elevate active-elevate-2 cursor-pointer"
              data-testid={`search-result-${user.id}`}
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <RankTag rank={user.rank as any} />
                  <span className="font-mono font-semibold">{user.username}</span>
                </div>
                <div className="text-sm text-muted-foreground">
                  {(() => {
                    const normalizedRank = normalizeRank(user.rank);
                    const progress = getStarsProgress(normalizedRank, user.stars);
                    return `${progress.current}★/${progress.max}★`;
                  })()} • {user.achievements.slice(0, 2).join(" ")}
                </div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
