/**
 * In-page Google sign-in (no redirect, no new tab).
 *
 * Uses Google Identity Services: the account chooser appears on top of our
 * page (FedCM / One Tap). Google returns an ID token, and Supabase turns it
 * into a session with signInWithIdToken. A random nonce protects the token
 * from being replayed: Google gets its SHA-256 hash, Supabase gets the raw
 * value and checks they match.
 *
 * Needs VITE_GOOGLE_CLIENT_ID (the same Web client ID that is set in
 * Supabase → Authentication → Providers → Google), and this site's address
 * in Google Cloud → Credentials → Authorized JavaScript origins.
 */
import { supabase } from "@/lib/supabase";

export const GOOGLE_CLIENT_ID = ((import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || "").trim();

type CredentialResponse = { credential?: string };
type PromptMoment = {
  isNotDisplayed?: () => boolean;
  isSkippedMoment?: () => boolean;
  isDismissedMoment?: () => boolean;
  getDismissedReason?: () => string;
};
type GoogleId = {
  initialize: (config: Record<string, unknown>) => void;
  prompt: (listener?: (moment: PromptMoment) => void) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
  cancel: () => void;
};
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

let loading: Promise<GoogleId> | null = null;

export function loadGoogleIdentity(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (loading) return loading;
  loading = new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client?hl=en";
    script.async = true;
    script.defer = true;
    script.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error("Google sign-in did not load.")));
    script.onerror = () => {
      loading = null;
      reject(new Error("Couldn't reach Google. Check your connection."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export async function makeNonce(): Promise<{ raw: string; hashed: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const raw = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return { raw, hashed };
}

export type GoogleSession = {
  /** Show Google's account chooser on this page. Resolves false if Google hid it. */
  prompt: () => Promise<boolean>;
  /** Draw Google's own small button (fallback when the chooser is hidden). */
  renderFallback: (parent: HTMLElement, width: number) => void;
  cancel: () => void;
};

/**
 * Prepare in-page Google sign-in. `onSignedIn` runs after Supabase has a
 * session; `onError` gets a plain message.
 */
export async function setupGoogleSignIn(opts: {
  context: "signin" | "signup";
  onSignedIn: () => void;
  onError: (message: string) => void;
  onBusy?: (busy: boolean) => void;
}): Promise<GoogleSession> {
  if (!GOOGLE_CLIENT_ID) throw new Error("Google sign-in is not set up (VITE_GOOGLE_CLIENT_ID is missing).");
  const id = await loadGoogleIdentity();
  const nonce = await makeNonce();
  id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    nonce: nonce.hashed,
    context: opts.context,
    ux_mode: "popup",
    auto_select: false,
    cancel_on_tap_outside: true,
    itp_support: true,
    use_fedcm_for_prompt: true,
    callback: async (response: CredentialResponse) => {
      if (!response.credential) {
        opts.onError("Google didn't return an account. Please try again.");
        return;
      }
      opts.onBusy?.(true);
      const { error } = await supabase.auth.signInWithIdToken({ provider: "google", token: response.credential, nonce: nonce.raw });
      if (error) {
        opts.onBusy?.(false);
        opts.onError(
          /nonce/i.test(error.message)
            ? "Google sign-in expired. Please try again."
            : /audience|client id|not enabled/i.test(error.message)
              ? "Google sign-in isn't set up for this site yet. Ask the admin to add this Google Client ID in Supabase."
              : error.message || "Couldn't sign in with Google.",
        );
        return;
      }
      opts.onSignedIn();
    },
  });
  return {
    prompt: () =>
      new Promise<boolean>((resolve) => {
        let settled = false;
        const done = (shown: boolean) => {
          if (!settled) {
            settled = true;
            resolve(shown);
          }
        };
        try {
          id.prompt((moment) => {
            if (moment.isNotDisplayed?.() || moment.isSkippedMoment?.()) done(false);
            else done(true);
          });
        } catch {
          done(false);
        }
        // FedCM may not report a moment at all; assume it showed.
        window.setTimeout(() => done(true), 2500);
      }),
    renderFallback: (parent, width) => {
      parent.innerHTML = "";
      id.renderButton(parent, { type: "standard", theme: "outline", size: "large", shape: "pill", text: opts.context === "signup" ? "signup_with" : "continue_with", locale: "en", width });
    },
    cancel: () => {
      try {
        id.cancel();
      } catch {
        /* ignore */
      }
    },
  };
}
