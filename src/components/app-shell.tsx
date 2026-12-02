import type { ReactNode } from "react";
import { AppNavigation } from "./app-navigation";
import { AuthProvider } from "./auth-provider";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <div className="app-shell">
        <AppNavigation />
        {children}
      </div>
    </AuthProvider>
  );
}
