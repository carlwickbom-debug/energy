"use client";

import type { User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export interface UserPreferences {
  preferredCountry: string;
  preferredZone: string;
  preferredLocation: string;
}

interface AuthContextValue {
  user: User | null;
  idToken: string | null;
  loading: boolean;
  preferences: UserPreferences | null;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  savePreferences: (next: UserPreferences) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const syncSession = useCallback(async (token: string) => {
    try {
      const response = await fetch("/api/user/preferences", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (response.ok) {
        const body = await response.json();
        setPreferences(body.preferences ?? null);
      }
    } catch {
      // Keep UI interactive even if preference sync fails transiently
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    Promise.all([import("firebase/auth"), import("@/lib/firebase")])
      .then(([{ onIdTokenChanged }, { auth }]) => {
        if (!active) return;
        unsubscribe = onIdTokenChanged(auth, async (nextUser) => {
          setUser(nextUser);
          if (!nextUser) {
            setIdToken(null);
            setPreferences(null);
            setLoading(false);
            return;
          }

          try {
            const token = await nextUser.getIdToken();
            setIdToken(token);
            await syncSession(token);
          } catch {
            setIdToken(null);
          } finally {
            setLoading(false);
          }
        });
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [syncSession]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const [{ signInWithPopup }, { auth, googleAuthProvider }] = await Promise.all([
        import("firebase/auth"),
        import("@/lib/firebase"),
      ]);
      const result = await signInWithPopup(auth, googleAuthProvider);
      const token = await result.user.getIdToken();
      setIdToken(token);
      await syncSession(token);
    } catch {
      setAuthError("Sign-in was cancelled or could not be completed.");
    }
  }, [syncSession]);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    const [{ signOut }, { auth }] = await Promise.all([
      import("firebase/auth"),
      import("@/lib/firebase"),
    ]);
    await signOut(auth);
    setIdToken(null);
    setPreferences(null);
  }, []);

  const savePreferences = useCallback(
    async (next: UserPreferences) => {
      if (!user) return;
      const token = idToken ?? (await user.getIdToken());
      const response = await fetch("/api/user/preferences", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(next),
      });
      if (response.ok) {
        const body = await response.json();
        setPreferences(body.preferences ?? next);
      }
    },
    [idToken, user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        idToken,
        loading,
        preferences,
        authError,
        signInWithGoogle,
        signOutUser,
        savePreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useOptionalAuth() {
  return useContext(AuthContext) ?? null;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
