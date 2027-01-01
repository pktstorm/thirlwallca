import { AlertDialog } from "radix-ui"
import { create } from "zustand"

interface Question {
  title: string
  body?: string
  /** What the button does, such as "Delete" */
  action: string
  /** For things that can't be undone */
  danger?: boolean
}

const useQuestion = create<{ question: Question | null; answer: (yes: boolean) => void }>(() => ({
  question: null,
  answer: () => {},
}))

/** Asks before doing something. `if (await confirm({ title: "Delete it?", action: "Delete" })) …` */
export function confirm(question: Question): Promise<boolean> {
  useQuestion.getState().answer(false)
  return new Promise((resolve) => {
    useQuestion.setState({
      question,
      answer: (yes) => {
        useQuestion.setState({ question: null, answer: () => {} })
        resolve(yes)
      },
    })
  })
}

/** Shows the questions asked with confirm(). Rendered once, for the whole site. */
export function ConfirmDialog() {
  const { question, answer } = useQuestion()
  return (
    <AlertDialog.Root open={!!question} onOpenChange={(open) => !open && answer(false)}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[60] grid grid-cols-[minmax(0,1fr)] place-items-center overflow-y-auto bg-black/50 p-4">
          <AlertDialog.Content className="w-full max-w-sm rounded-2xl border border-sage-200 bg-white p-6 shadow-xl dark:border-dark-border dark:bg-dark-card">
            <AlertDialog.Title className="text-lg font-bold text-earth-900 dark:text-dark-text">{question?.title}</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm leading-relaxed text-sage-500">{question?.body}</AlertDialog.Description>
            <div className="mt-6 flex justify-end gap-3">
              <AlertDialog.Cancel className="rounded-lg bg-sage-100 px-4 py-2.5 text-sm font-medium text-earth-900 transition-colors hover:bg-sage-200 dark:bg-dark-surface dark:text-dark-text dark:hover:bg-dark-border">
                Cancel
              </AlertDialog.Cancel>
              {/* Not AlertDialog.Action: closing would answer "no" first */}
              <button
                type="button"
                onClick={() => answer(true)}
                className={
                  question?.danger
                    ? "rounded-lg bg-red-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-800"
                    : "rounded-lg bg-primary-dark px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-primary hover:text-earth-900"
                }
              >
                {question?.action}
              </button>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Overlay>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}

export const confirmDiscard = () =>
  confirm({ title: "Leave without saving?", body: "What you've typed will be lost.", action: "Leave", danger: true })
