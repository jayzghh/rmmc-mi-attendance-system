import { useEffect, useRef, useState } from "react";
import { Camera, Loader2 } from "@/components/icons";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  BIO_MAX,
  NAME_MAX,
  saveOwnProfile,
  uploadProfileImage,
  validateImageFile,
  type Person,
} from "@/lib/people";
import { Avatar } from "./ProfileView";

type Props = {
  person: Person;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (person: Person) => void;
};

export default function EditProfileDialog({ person, open, onOpenChange, onSaved }: Props) {
  const [name, setName] = useState(person.full_name || "");
  const [bio, setBio] = useState(person.bio || "");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const avatarInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);

  // Start fresh every time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setName(person.full_name || "");
    setBio(person.bio || "");
    setAvatarFile(null);
    setCoverFile(null);
    setError("");
  }, [open, person.full_name, person.bio]);

  useEffect(() => {
    if (!avatarFile) return setAvatarPreview(null);
    const url = URL.createObjectURL(avatarFile);
    setAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatarFile]);
  useEffect(() => {
    if (!coverFile) return setCoverPreview(null);
    const url = URL.createObjectURL(coverFile);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  const pick = (kind: "avatar" | "cover") => (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) return setError(problem);
    setError("");
    if (kind === "avatar") setAvatarFile(file);
    else setCoverFile(file);
  };

  const save = async () => {
    if (busy) return;
    if (!name.trim()) return setError("Name cannot be empty.");
    setBusy(true);
    setError("");
    try {
      const changes: Parameters<typeof saveOwnProfile>[1] = { full_name: name, bio };
      if (avatarFile) changes.avatar_url = await uploadProfileImage(person.id, "avatar", avatarFile);
      if (coverFile) changes.cover_url = await uploadProfileImage(person.id, "cover", coverFile);
      const saved = await saveOwnProfile(person.id, changes);
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your profile.");
    } finally {
      setBusy(false);
    }
  };

  const cover = coverPreview || person.cover_url;
  const shownPerson = { ...person, full_name: name || person.full_name, avatar_url: avatarPreview || person.avatar_url };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="z-[300] max-h-[92vh] max-w-xl overflow-y-auto p-0">
        <div
          className="relative h-32 bg-gradient-to-br from-[#0a1226] via-[#1b2f6e] to-[#4a68c9] bg-cover bg-center"
          style={cover ? { backgroundImage: `url(${cover})` } : undefined}
        >
          <button
            type="button"
            onClick={() => coverInput.current?.click()}
            className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-[11px] font-bold text-[#20212b] shadow hover:bg-white"
          >
            <Camera size={13} /> Change cover
          </button>
          <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick("cover")} aria-label="Cover picture" />
        </div>
        <div className="px-6 pb-6">
          <div className="-mt-10 flex items-end gap-3">
            <div className="relative">
              <Avatar person={shownPerson} size={84} className="border-4 border-white shadow-lg" />
              <button
                type="button"
                onClick={() => avatarInput.current?.click()}
                className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full bg-[#3f51c5] text-white shadow hover:bg-[#303fae]"
                aria-label="Change profile photo"
              >
                <Camera size={14} />
              </button>
              <input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={pick("avatar")} aria-label="Profile photo" />
            </div>
          </div>
          <DialogTitle className="mt-4 font-display text-lg">Edit profile</DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            Your name, photo, cover and bio are saved to your account and shown to your colleagues.
          </DialogDescription>

          <label className="mt-4 block text-xs font-bold text-[#20212b]">
            Full name
            <input
              value={name}
              maxLength={NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-[#e5ded5] bg-white p-3 text-sm font-normal outline-none focus:border-[#3f51c5]"
            />
          </label>
          <label className="mt-4 block text-xs font-bold text-[#20212b]">
            Bio
            <textarea
              value={bio}
              maxLength={BIO_MAX}
              rows={4}
              onChange={(event) => setBio(event.target.value)}
              placeholder="Tell people a little about yourself"
              className="mt-1.5 w-full resize-none rounded-lg border border-[#e5ded5] bg-white p-3 text-sm font-normal outline-none focus:border-[#3f51c5]"
            />
            <span className="mt-1 block text-right text-[11px] font-normal text-[#8c877f]">{bio.length}/{BIO_MAX}</span>
          </label>
          <p className="mt-1 text-[11px] text-[#8c877f]">
            Role, department and email are managed by the system and can't be edited here.
          </p>

          {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onOpenChange(false)}
              className="rounded-lg border border-[#d9d3ca] px-5 py-2.5 text-xs font-bold text-[#77736d] transition hover:bg-[#faf8f4] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={save}
              className="inline-flex items-center gap-2 rounded-lg bg-[#3f51c5] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#303fae] disabled:opacity-60"
            >
              {busy && <Loader2 size={14} className="animate-spin" />} Save changes
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
