import { describe, expect, it } from "vitest"
import { toDocument } from "./storyContent"

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })

describe("toDocument", () => {
  it("keeps the paragraphs of plain text", () => {
    const doc = { type: "doc", content: [p("Born in Leeds."), p("Moved to Ottawa.")] }
    expect(toDocument({ text: "Born in Leeds.\n\nMoved to Ottawa.\n" })).toEqual(doc)
    expect(toDocument("Born in Leeds.\nMoved to Ottawa.")).toEqual(doc)
  })

  it("reads the older blocks", () => {
    expect(
      toDocument([
        { type: "h1", children: [{ text: "Early life" }] },
        { type: "p", children: [{ text: "Born " }, { text: "in Leeds." }] },
      ]).content,
    ).toEqual([{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Early life" }] }, p("Born in Leeds.")])
  })

  it("leaves what the editor saved alone, and copes with nothing", () => {
    const saved = { type: "doc", content: [p("Hello")] }
    expect(toDocument(saved)).toBe(saved)
    expect(toDocument(null).content).toEqual([])
    expect(toDocument({}).content).toEqual([])
  })
})
