import { EditorContent, useEditor, useEditorState, type JSONContent } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import { Bold, Heading2, Italic, List, Quote, Redo2, Undo2 } from "lucide-react"
import { cn } from "../../lib/utils"

interface StoryTextEditorProps {
  initial: JSONContent
  onChange: (content: JSONContent) => void
}

export function StoryTextEditor({ initial, onChange }: StoryTextEditorProps) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, code: false, codeBlock: false, link: { openOnClick: false } })],
    content: initial,
    onUpdate: ({ editor }) => onChange(editor.getJSON()),
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Story",
        class: "story-text min-h-[250px] px-4 py-5 focus:outline-none sm:min-h-[400px] sm:px-6",
      },
    },
  })
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      heading: editor.isActive("heading"),
      list: editor.isActive("bulletList"),
      quote: editor.isActive("blockquote"),
      undo: editor.can().undo(),
      redo: editor.can().redo(),
    }),
  })
  const change = () => editor.chain().focus()

  const buttons = [
    { name: "Bold", Icon: Bold, pressed: on.bold, run: () => change().toggleBold().run() },
    { name: "Italic", Icon: Italic, pressed: on.italic, run: () => change().toggleItalic().run() },
    { name: "Heading", Icon: Heading2, pressed: on.heading, run: () => change().toggleHeading({ level: 2 }).run() },
    { name: "List", Icon: List, pressed: on.list, run: () => change().toggleBulletList().run() },
    { name: "Quote", Icon: Quote, pressed: on.quote, run: () => change().toggleBlockquote().run() },
    { name: "Undo", Icon: Undo2, off: !on.undo, run: () => change().undo().run() },
    { name: "Redo", Icon: Redo2, off: !on.redo, run: () => change().redo().run() },
  ]

  return (
    <div className="rounded-xl border border-sage-200 bg-parchment focus-within:border-primary focus-within:ring-2 focus-within:ring-primary dark:border-dark-border dark:bg-dark-surface">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-1 border-b border-sage-200 p-2 dark:border-dark-border">
        {buttons.map(({ name, Icon, pressed, off, run }) => (
          <button
            key={name}
            type="button"
            aria-label={name}
            title={name}
            aria-pressed={pressed}
            disabled={off}
            onMouseDown={(e) => e.preventDefault()} // keep the cursor in the story
            onClick={run}
            className={cn(
              "rounded-lg p-2.5 text-earth-800 transition-colors hover:bg-sage-100 disabled:opacity-40 dark:text-dark-text dark:hover:bg-dark-card",
              pressed && "bg-primary/20 dark:bg-primary/20",
            )}
          >
            <Icon className="h-4 w-4" />
          </button>
        ))}
      </div>
      <EditorContent editor={editor} />
    </div>
  )
}
