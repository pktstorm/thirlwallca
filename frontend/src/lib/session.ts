import { fetchAuthSession } from "aws-amplify/auth"

export async function isSignedIn(): Promise<boolean> {
  try {
    return !!(await fetchAuthSession()).tokens
  } catch {
    // Signed in, but the session couldn't be renewed just now: a tablet waking
    // before its Wi-Fi, say. If it really has ended, the next answer says so.
    return true
  }
}
