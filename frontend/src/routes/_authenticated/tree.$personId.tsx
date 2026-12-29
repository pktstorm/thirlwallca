import { createFileRoute } from "@tanstack/react-router"
import { FamilyExplorer } from "../../components/family/FamilyExplorer"

export const Route = createFileRoute("/_authenticated/tree/$personId")({
  component: TreePersonPage,
})

function TreePersonPage() {
  const { personId } = Route.useParams()
  return <FamilyExplorer personId={personId} />
}
