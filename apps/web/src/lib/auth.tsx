"use client";

import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { getDb, getFirebaseAuth, isFirebaseConfigured } from "./firebaseClient";
import type { Profile } from "./types";

interface AuthState {
  configured: boolean;
  loading: boolean;
  user: User | null;
  profile: Profile | null;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  configured: false,
  loading: true,
  user: null,
  profile: null,
  logout: async () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const configured = isFirebaseConfigured();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      return;
    }
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const snap = await getDoc(doc(getDb(), "profiles", firebaseUser.uid));
          if (snap.exists()) {
            const data = snap.data();
            setProfile({
              id: snap.id,
              companyId: data.companyId as string,
              branchId: (data.branchId as string | null) ?? null,
              fullName: (data.fullName as string) ?? firebaseUser.email ?? "",
              role: data.role as Profile["role"],
              active: (data.active as boolean) ?? true,
            });
          } else {
            setProfile(null);
          }
        } catch {
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, [configured]);

  const value = useMemo<AuthState>(
    () => ({
      configured,
      loading,
      user,
      profile,
      logout: async () => {
        await signOut(getFirebaseAuth());
      },
    }),
    [configured, loading, user, profile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
