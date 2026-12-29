import { createFileRoute } from "@tanstack/react-router"
import { EveryoneView } from "../../components/family/EveryoneView"
import { FamilyError, FamilyLoading, FamilyShell } from "../../components/family/FamilyShell"
import { useFamily } from "../../components/family/useFamily"

export const Route = createFileRoute("/_authenticated/tree/everyone")({
  component: EveryonePage,
})

function EveryonePage() {
  const { user, graph, meId, relationTo, isError, refetch } = useFamily()
  return (
    <FamilyShell>
      {isError ? (
        <FamilyError onRetry={refetch} />
      ) : graph && user ? (
        <EveryoneView graph={graph} meId={meId} relationTo={relationTo} />
      ) : (
        <FamilyLoading />
      )}
    </FamilyShell>
  )
}
