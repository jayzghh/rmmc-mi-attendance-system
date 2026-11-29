/**
 * People + profile data.
 *
 * One source of truth: the Supabase `profiles` row (name, bio, avatar, cover)
 * and the `profile-media` storage bucket for the pictures. The old
 * browser-only (localStorage) profile is only read once, to move a person's
 * existing photo/cover/bio into Supabase.
 *
 * Pure helpers are exported so they can be unit tested without a network.
 */

import { supabase } from "@/lib/supabase";

type Client = typeof supabase;

export type Person = {
  id: string;
  full_name: string | null;
  username: string | null;
  email: string | null;
  role: string | null;
  avatar_url: string | null;
  cover_url: string | null;
  bio: string | null;
  department_id: string | null;
  account_status: string | null;
  created_at: string | null;
  last_login_at: string | null;
  last_seen_at?: string | null;
};

export const PERSON_SELECT =
  "id, full_name, username, email, role, avatar_url, cover_url, bio, department_id, account_status, created_at, last_login_at, last_seen_at";

export const BIO_MAX = 300;
export const NAME_MAX = 80;
export const IMAGE_MAX_BYTES = 3 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MEDIA_BUCKET = "profile-media";

export type Viewer = {
  id: string | null;
  isAdmin: boolean;
  isTopAdmin: boolean;
  departmentId: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPersonId = (value: string | null | undefined): value is string => UUID_RE.test((value || "").trim());

export function initialsOf(name: string | null | undefined): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}

export function displayName(person: Pick<Person, "full_name" | "username" | "email">): string {
  return (
    (person.full_name || "").trim() ||
    (person.username || "").trim() ||
    (person.email || "").split("@")[0] ||
    "Unnamed user"
  );
}

export function roleLabel(role: string | null | undefined): string {
  if (role === "admin") return "Administrator";
  if (role === "instructor") return "Instructor";
  return "Member";
}

/** Department text for a person. Admins with no department are the top admin. */
export function departmentText(
  person: Pick<Person, "role" | "department_id">,
  nameOf: (id: string | null | undefined) => string,
): string {
  if (person.department_id) return nameOf(person.department_id) || "Department";
  if (person.role === "admin") return "All departments";
  return "No department yet";
}

export function cleanBio(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, BIO_MAX);
}

export function splitName(name: string): { first: string; last: string } {
  const parts = cleanName(name).split(" ").filter(Boolean);
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") };
}

export function cleanName(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
}

/** Returns an error message, or null when the picture is fine. */
export function validateImageFile(file: { type: string; size: number } | null | undefined): string | null {
  if (!file) return "Choose a picture first.";
  if (!IMAGE_TYPES.includes(file.type)) return "Use a JPG, PNG or WebP picture.";
  if (file.size > IMAGE_MAX_BYTES) return "Picture is too big. Keep it under 3 MB.";
  return null;
}

export function imageExtension(type: string): string {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return "jpg";
}

/** Storage path must start with the user's id: the bucket policy enforces it. */
export function mediaPath(userId: string, kind: "avatar" | "cover", type: string, stamp = Date.now()): string {
  return `${userId}/${kind}-${stamp}.${imageExtension(type)}`;
}

/** Who may be listed for this viewer. Email is shown only to admins and to yourself. */
export function visiblePeople(viewer: Viewer, people: Person[]): Person[] {
  const usable = people.filter((p) => p.id && (p.role === "admin" || p.role === "instructor"));
  if (viewer.isTopAdmin) return usable;
  return usable.filter((p) => {
    if (p.id === viewer.id) return true;
    if (p.role === "admin") return true;
    if (viewer.departmentId && p.department_id === viewer.departmentId) return true;
    return false;
  });
}

export function canSeeEmail(viewer: Viewer, personId: string): boolean {
  return viewer.isAdmin || (!!viewer.id && viewer.id === personId);
}

export function filterPeople(people: Person[], query: string, role: "all" | "admin" | "instructor"): Person[] {
  const q = query.trim().toLowerCase();
  return people
    .filter((p) => role === "all" || p.role === role)
    .filter((p) => !q || `${displayName(p)} ${p.username || ""}`.toLowerCase().includes(q))
    .sort((a, b) => displayName(a).localeCompare(displayName(b)));
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Lower-case, trimmed email; "" when it doesn't look like an email. */
export function normalizeEmail(value: string | null | undefined): string {
  const email = (value || "").trim().toLowerCase();
  return EMAIL_RE.test(email) ? email : "";
}

/** Escape LIKE wildcards so an email is matched literally. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export type EmailLookupResult =
  | { kind: "found"; person: Person }
  | { kind: "not_found" }
  | { kind: "invalid" };

/** Find the one account that uses this email (case-insensitive). */
export async function findPersonByEmail(email: string, client: Client = supabase): Promise<EmailLookupResult> {
  const normalized = normalizeEmail(email);
  if (!normalized) return { kind: "invalid" };
  const { data, error } = await client
    .from("profiles")
    .select(PERSON_SELECT)
    .ilike("email", escapeLike(normalized))
    .limit(2);
  if (error) throw new Error(error.message || "Couldn't look up that email.");
  const rows = ((data ?? []) as Person[]).filter((p) => normalizeEmail(p.email) === normalized);
  if (rows.length === 0) return { kind: "not_found" };
  return { kind: "found", person: rows[0] };
}

/**
 * Search people by name, username or email (partial match). Used by the
 * "type a name or Gmail" pickers. Signed-in users only (RLS).
 */
export async function searchPeople(
  query: string,
  options: { role?: "instructor" | "admin"; limit?: number } = {},
  client: Client = supabase,
): Promise<Person[]> {
  // Keep only safe characters (letters, numbers, space, @ . _ -) so the text
  // can't break out of the filter.
  const q = query.normalize("NFKC").replace(/[^\p{L}\p{N} @._-]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (q.length < 2) return [];
  const pattern = `"%${q}%"`;
  let request = client
    .from("profiles")
    .select(PERSON_SELECT)
    .or(`full_name.ilike.${pattern},username.ilike.${pattern},email.ilike.${pattern}`)
    .order("full_name")
    .limit(options.limit ?? 8);
  if (options.role) request = request.eq("role", options.role);
  const { data, error } = await request;
  if (error) throw new Error(error.message || "Couldn't search people.");
  return (data ?? []) as Person[];
}

export async function fetchPeople(client: Client = supabase): Promise<Person[]> {
  const { data, error } = await client.from("profiles").select(PERSON_SELECT).order("full_name");
  if (error) throw new Error(error.message || "Couldn't load people.");
  return (data ?? []) as Person[];
}

export async function fetchPerson(id: string, client: Client = supabase): Promise<Person | null> {
  if (!isPersonId(id)) return null;
  const { data, error } = await client.from("profiles").select(PERSON_SELECT).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message || "Couldn't load this profile.");
  return (data as Person | null) ?? null;
}

export async function uploadProfileImage(
  userId: string,
  kind: "avatar" | "cover",
  file: Blob & { type: string },
  client: Client = supabase,
): Promise<string> {
  const problem = validateImageFile(file);
  if (problem) throw new Error(problem);
  const path = mediaPath(userId, kind, file.type);
  const { error } = await client.storage.from(MEDIA_BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false,
    cacheControl: "31536000",
  });
  if (error) throw new Error(error.message || "Couldn't upload the picture.");
  const { data } = client.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export type OwnProfileChanges = {
  full_name?: string;
  bio?: string;
  avatar_url?: string | null;
  cover_url?: string | null;
};

/** Only these four columns are ever sent. Role/department cannot be changed here. */
export function buildProfilePatch(changes: OwnProfileChanges): Record<string, string | null> {
  const patch: Record<string, string | null> = {};
  if (changes.full_name !== undefined) {
    const name = cleanName(changes.full_name);
    if (!name) throw new Error("Name cannot be empty.");
    patch.full_name = name;
    // Keep first/last name in step: greetings and onboarding read them.
    // A one-word name keeps the existing last name so the profile stays complete.
    const { first, last } = splitName(name);
    patch.first_name = first;
    if (last) patch.last_name = last;
  }
  if (changes.bio !== undefined) patch.bio = cleanBio(changes.bio) || null;
  if (changes.avatar_url !== undefined) patch.avatar_url = changes.avatar_url;
  if (changes.cover_url !== undefined) patch.cover_url = changes.cover_url;
  return patch;
}

export async function saveOwnProfile(
  userId: string,
  changes: OwnProfileChanges,
  client: Client = supabase,
): Promise<Person> {
  const patch = buildProfilePatch(changes);
  if (Object.keys(patch).length === 0) throw new Error("Nothing to save.");
  const { data, error } = await client
    .from("profiles")
    .update(patch)
    .eq("id", userId)
    .select(PERSON_SELECT)
    .maybeSingle();
  if (error) throw new Error(error.message || "Couldn't save your profile.");
  if (!data) throw new Error("Couldn't save your profile. Please sign in again.");
  return data as Person;
}

/** Turn a legacy browser-stored picture (data URL) into an uploadable blob. */
export async function dataUrlToBlob(dataUrl: string): Promise<Blob | null> {
  if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(dataUrl)) return null;
  try {
    const res = await fetch(dataUrl);
    return await res.blob();
  } catch {
    return null;
  }
}

export type LegacyProfile = { name?: string; bio?: string; photo?: string; coverPhoto?: string };

export function readLegacyProfile(storageKey: string): LegacyProfile {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || "null");
    return raw && typeof raw === "object" ? (raw as LegacyProfile) : {};
  } catch {
    return {};
  }
}

/**
 * Mirror the Supabase profile into the old browser keys so the header, inbox
 * and other older screens show the same name/photo. Supabase wins.
 */
export function mirrorToLegacy(storageKey: string, updatedEvent: string, person: Person): void {
  try {
    const current = readLegacyProfile(storageKey);
    const next = {
      ...current,
      name: displayName(person),
      email: person.email || (current as { email?: string }).email || "",
      // Never blank an old local picture/bio before it has been moved to Supabase.
      bio: person.bio ?? current.bio ?? "",
      photo: person.avatar_url || current.photo || "",
      coverPhoto: person.cover_url || current.coverPhoto || "",
    };
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    localStorage.setItem(storageKey, JSON.stringify(next));
    window.dispatchEvent(new Event(updatedEvent));
  } catch {
    /* storage unavailable: the page still works from Supabase */
  }
}

/**
 * One-time move of an old browser-only bio/photo/cover into Supabase.
 * Only fills fields that are empty in Supabase, never overwrites.
 */
export async function migrateLegacyProfile(
  person: Person,
  storageKey: string,
  client: Client = supabase,
): Promise<Person | null> {
  const flag = `rmmc.profileMigrated.${person.id}`;
  try {
    if (localStorage.getItem(flag)) return null;
    // Only move browser data that belongs to THIS account (never the last
    // person who used this computer).
    if (localStorage.getItem("rmmc-cache-owner") !== person.id) return null;
  } catch {
    return null;
  }
  const legacy = readLegacyProfile(storageKey);
  const changes: OwnProfileChanges = {};
  if (!person.bio && legacy.bio && legacy.bio.trim()) changes.bio = legacy.bio;
  let failed = false;
  if (!person.cover_url && legacy.coverPhoto) {
    const blob = await dataUrlToBlob(legacy.coverPhoto);
    if (blob && !validateImageFile(blob)) {
      try {
        changes.cover_url = await uploadProfileImage(person.id, "cover", blob, client);
      } catch {
        failed = true;
      }
    }
  }
  if (!person.avatar_url && legacy.photo) {
    const blob = await dataUrlToBlob(legacy.photo);
    if (blob && !validateImageFile(blob)) {
      try {
        changes.avatar_url = await uploadProfileImage(person.id, "avatar", blob, client);
      } catch {
        failed = true;
      }
    }
  }
  let saved: Person | null = null;
  if (Object.keys(changes).length > 0) {
    try {
      saved = await saveOwnProfile(person.id, changes, client);
    } catch {
      failed = true;
    }
  }
  if (!failed) {
    try {
      localStorage.setItem(flag, "1");
    } catch {
      /* ignore */
    }
  }
  return saved;
}
