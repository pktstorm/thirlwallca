import { create } from "zustand"
import { signOut } from "aws-amplify/auth"
import { api } from "@/lib/api"
import { queryClient } from "@/lib/queryClient"

interface User {
  id: string
  email: string
  displayName: string
  role: "admin" | "editor" | "viewer"
  linkedPersonId: string | null
  avatarUrl: string | null
}

interface AuthState {
  user: User | null
  isAuthenticated: boolean
  isLoading: boolean
  setUser: (user: User | null) => void
  setLoading: (loading: boolean) => void
  setLinkedPersonId: (personId: string | null) => void
  logout: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  setUser: (user) => {
    // On a shared computer, the next person must not see what the last one loaded
    if (get().user && get().user?.id !== user?.id) queryClient.clear()
    set({ user, isAuthenticated: !!user, isLoading: false })
  },
  setLoading: (isLoading) => set({ isLoading }),
  setLinkedPersonId: (personId) =>
    set((s) => ({
      user: s.user ? { ...s.user, linkedPersonId: personId } : null,
    })),
  logout: async () => {
    // Photos are let through by cookies only the server can remove
    await api.delete("/auth/me/photo-access", { timeout: 3000 }).catch(() => {})
    try {
      await signOut()
    } catch {
      // Ignore errors — clear local state regardless
    }
    queryClient.clear()
    set({ user: null, isAuthenticated: false, isLoading: false })
  },
}))
