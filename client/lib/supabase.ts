import { createClient } from '@supabase/supabase-js'

// Snapshot of the address bar BEFORE Supabase reads (and clears) the sign-in
// details in it, so the callback page can tell an email confirmation apart.
export const initialAuthUrl = typeof window === 'undefined'
  ? { hash: '', search: '' }
  : { hash: window.location.hash, search: window.location.search }

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey
)