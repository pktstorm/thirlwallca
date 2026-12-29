import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { api } from "../../lib/api"
import { buildFamilyGraph, createRelationshipFinder } from "../../lib/family"
import { useAuthStore } from "../../stores/authStore"
import type { ApiTreeEdge, ApiTreeNode } from "../tree/FamilyTreeCanvas"

const NOBODY = () => null

/** The whole family, loaded once, plus how everyone in it relates to the signed-in user. */
export function useFamily() {
  const user = useAuthStore((s) => s.user)
  const query = useQuery({
    queryKey: ["tree", "family"],
    queryFn: async () => (await api.get<{ nodes: ApiTreeNode[]; edges: ApiTreeEdge[] }>("/tree")).data,
  })
  const graph = useMemo(() => (query.data ? buildFamilyGraph(query.data.nodes, query.data.edges) : null), [query.data])
  const meId = graph && user?.linkedPersonId && graph.people.has(user.linkedPersonId) ? user.linkedPersonId : null
  const relationTo = useMemo(() => (graph && meId ? createRelationshipFinder(graph, meId) : NOBODY), [graph, meId])

  return { user, graph, meId, relationTo, isError: query.isError, refetch: query.refetch }
}
