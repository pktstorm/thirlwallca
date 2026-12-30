import { useMemo } from "react"
import { renderJSONContentToReactElement } from "@tiptap/static-renderer/json/react"
import { toDocument } from "../../lib/storyContent"

const render = renderJSONContentToReactElement({
  nodeMapping: {
    doc: ({ children }) => <>{children}</>,
    paragraph: ({ children }) => <p>{children}</p>,
    text: ({ node }) => node.text ?? "",
    heading: ({ node, children }) => (node.attrs?.level === 2 ? <h3>{children}</h3> : <h4>{children}</h4>),
    bulletList: ({ children }) => <ul>{children}</ul>,
    orderedList: ({ children }) => <ol>{children}</ol>,
    listItem: ({ children }) => <li>{children}</li>,
    blockquote: ({ children }) => <blockquote>{children}</blockquote>,
    hardBreak: () => <br />,
    horizontalRule: () => <hr />,
  },
  markMapping: {
    bold: ({ children }) => <strong>{children}</strong>,
    italic: ({ children }) => <em>{children}</em>,
    underline: ({ children }) => <u>{children}</u>,
    strike: ({ children }) => <s>{children}</s>,
    link: ({ mark, children }) => {
      const href = String(mark.attrs?.href ?? "")
      return /^(https?:|mailto:)/i.test(href) ? (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      ) : (
        <>{children}</>
      )
    },
  },
  // Something this page doesn't know how to draw still shows its words
  unhandledNode: ({ children }) => <>{children}</>,
  unhandledMark: ({ children }) => <>{children}</>,
})

export function StoryContent({ content }: { content: unknown }) {
  const story = useMemo(() => render({ content: toDocument(content) as Parameters<typeof render>[0]["content"] }), [content])
  return <div className="story-text">{story}</div>
}
