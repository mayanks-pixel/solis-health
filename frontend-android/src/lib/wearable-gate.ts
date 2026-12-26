// Signed-in (email account) check. Used only for Backup & Restore, whose
// Encrypted Snapshots are tied to the Solis account. Health Connect, charts
// and purchases work in every session, guests included.
type AuthSnapshot = {
  status: string;
  user: { provider?: string | null; linked_providers?: string[] } | null;
};

let auth: AuthSnapshot = { status: "loading", user: null };

/** Called by AuthProvider whenever the auth state changes. */
export function setWearableAuth(next: AuthSnapshot): void {
  auth = next;
}

export function hasAppleOrGoogleSession(): boolean {
  if (auth.status !== "authenticated" || !auth.user) return false;
  const providers = new Set([auth.user.provider, ...(auth.user.linked_providers || [])]);
  return providers.has("email");
}
