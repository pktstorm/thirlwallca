import { createFileRoute, Navigate } from "@tanstack/react-router"
import { FamilyError, FamilyLoading, FamilyShell } from "../../components/family/FamilyShell"
import { StartPicker } from "../../components/family/StartPicker"
import { useFamily } from "../../components/family/useFamily"

export const Route = createFileRoute("/_authenticated/tree/")({
  component: TreeStartPage,
})

function TreeStartPage() {
  const { user, graph, meId, isError, refetch } = useFamily()

  if (meId) return <Navigate to="/tree/$personId" params={{ personId: meId }} replace />
  return (
    <FamilyShell>
      {isError ? <FamilyError onRetry={refetch} /> : graph && user ? <StartPicker graph={graph} /> : <FamilyLoading />}
    </FamilyShell>
  )
}
