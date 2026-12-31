import { useBlocker } from "@tanstack/react-router"
import { confirmDiscard } from "../components/ui/confirm"

/** Asks before leaving a page with unsaved typing. After saving, navigate with `ignoreBlocker: true`. */
export function useUnsavedWarning(dirty: boolean) {
  useBlocker({
    shouldBlockFn: async () => dirty && !(await confirmDiscard()),
    enableBeforeUnload: () => dirty,
  })
}
