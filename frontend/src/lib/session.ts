import { fetchAuthSession } from "aws-amplify/auth"

export async function isSignedIn(): Promise<boolean> {
  try {
    return !!(await fetchAuthSession()).tokens
  } catch {
    return false
  }
}
