import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "@/contexts/ThemeContext";
import UnderConstruction from "@/pages/UnderConstruction";

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <UnderConstruction />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
