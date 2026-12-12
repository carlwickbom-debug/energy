import type { ReactNode } from "react";
import { AppNavigation } from "./app-navigation";
import { AuthProvider } from "./auth-provider";
import { GridSecurityTicker } from "./grid-security-ticker";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <div className="app-shell">
        <AppNavigation />
        <div className="app-main-column">
          <GridSecurityTicker />
          {children}
        </div>
      </div>
    </AuthProvider>
  );
}
