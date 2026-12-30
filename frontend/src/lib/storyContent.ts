import type { JSONContent } from "@tiptap/core"

const paragraph = (text: string): JSONContent => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] })

const fromText = (text: string): JSONContent => ({
  type: "doc",
  content: text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(paragraph),
})

/** An older kind of block: `{ type: "h2", children: [{ text }] }` */
function fromBlock(block: { type?: string; children?: { text?: string }[] }): JSONContent {
  const text = block.children?.map((c) => c.text ?? "").join("") ?? ""
  if (block.type === "blockquote") return { type: "blockquote", content: [paragraph(text)] }
  if (block.type && /^h[1-6]$/.test(block.type))
    return { type: "heading", attrs: { level: block.type === "h1" ? 2 : 3 }, content: text ? [{ type: "text", text }] : [] }
  return paragraph(text)
}

/** Stories have been stored in several shapes over time. This turns any of them into what the editor uses. */
export function toDocument(content: unknown): JSONContent {
  if (typeof content === "string") return fromText(content)
  if (Array.isArray(content)) return { type: "doc", content: content.map(fromBlock) }
  if (content && typeof content === "object") {
    if ("type" in content && content.type === "doc") return content as JSONContent
    if ("text" in content && typeof content.text === "string") return fromText(content.text)
  }
  return { type: "doc", content: [] }
}
