import { useMutation } from "@tanstack/react-query"
import { confirm } from "../components/ui/confirm"
import { useAuthStore } from "../stores/authStore"
import { api } from "./api"

/** "This is me", undoing it, and deleting someone. Each asks first. */
export function usePersonActions(personId: string | null, name: string, onDeleted?: () => void) {
  const role = useAuthStore((s) => s.user?.role)
  const setLinkedPersonId = useAuthStore((s) => s.setLinkedPersonId)

  const link = useMutation({
    mutationFn: async () => (await api.put<{ linked_person_id: string }>("/auth/me/linked-person", { person_id: personId })).data,
    onSuccess: (data) => setLinkedPersonId(data.linked_person_id),
  })
  const unlink = useMutation({
    mutationFn: () => api.delete("/auth/me/linked-person"),
    onSuccess: () => setLinkedPersonId(null),
  })
  const remove = useMutation({
    mutationFn: () => api.delete(`/persons/${personId}`),
    onSuccess: onDeleted,
  })

  return {
    busy: link.isPending || unlink.isPending || remove.isPending,
    thisIsMe: async () => {
      const once = role === "viewer" ? " You can only choose once. If it goes wrong, an admin can undo it." : ""
      if (await confirm({ title: `Are you ${name}?`, body: `The site will show how everyone is related to you.${once}`, action: "Yes, this is me" }))
        link.mutate()
    },
    notMe: async () => {
      if (await confirm({ title: `Not ${name} after all?`, body: "You can choose again afterwards.", action: "This isn't me" })) unlink.mutate()
    },
    remove: async () => {
      if (
        await confirm({
          title: `Delete ${name}?`,
          body: "Their relationships, timeline and memories are deleted with them. This can't be undone.",
          action: "Delete",
          danger: true,
        })
      )
        remove.mutate()
    },
  }
}
