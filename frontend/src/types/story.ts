export interface Story {
  id: string
  title: string
  subtitle: string | null
  content: unknown // several shapes: read it with toDocument()
  coverImageUrl: string | null
  authorId: string
  published: boolean
  createdAt: string
  updatedAt: string
}
