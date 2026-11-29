import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { migrateLegacyProfile, mirrorToLegacy, type Person } from "@/lib/people";
import { usePerson, useViewer } from "@/lib/usePeople";
import EditProfileDialog from "./EditProfileDialog";
import ProfileView from "./ProfileView";
import PasswordCard from "./PasswordCard";

type Props = {
  /** Old browser-only profile key: read once for migration, then kept in sync for older screens. */
  legacyKey: string;
  legacyEvent: string;
};

/** The signed-in user's own profile page (admin and instructor). */
export default function MyProfile({ legacyKey, legacyEvent }: Props) {
  const { user, refreshProfile } = useAuth();
  const viewer = useViewer();
  const queryClient = useQueryClient();
  const { data: person, isLoading, error, refetch } = usePerson(user?.id ?? null);
  const [editing, setEditing] = useState(false);
  const migrating = useRef(false);

  // One-time: move an old browser-only photo/cover/bio into the account.
  useEffect(() => {
    if (!person || migrating.current) return;
    migrating.current = true;
    void migrateLegacyProfile(person, legacyKey).then((saved) => {
      if (saved) {
        queryClient.setQueryData(["person", saved.id], saved);
        void queryClient.invalidateQueries({ queryKey: ["people"] });
        void refreshProfile();
      }
    });
  }, [person, legacyKey, queryClient, refreshProfile]);

  // Keep older screens (header, inbox) showing the same name/photo.
  useEffect(() => {
    if (person) mirrorToLegacy(legacyKey, legacyEvent, person);
  }, [person, legacyKey, legacyEvent]);

  const onSaved = (saved: Person) => {
    queryClient.setQueryData(["person", saved.id], saved);
    void queryClient.invalidateQueries({ queryKey: ["people"] });
    mirrorToLegacy(legacyKey, legacyEvent, saved);
    void refreshProfile();
  };

  return (
    <main className="animate-page p-4 sm:p-8">
      <div className="mx-auto max-w-4xl">
        {isLoading && <p className="py-20 text-center text-sm text-[#8c877f]">Loading your profile…</p>}
        {!isLoading && (error || !person) && (
          <div className="rounded-2xl border border-[#ebe7e1] bg-white p-8 text-center">
            <p className="text-sm font-semibold text-[#20212b]">Couldn't load your profile.</p>
            <button onClick={() => void refetch()} className="mt-3 rounded-lg bg-[#3f51c5] px-4 py-2 text-xs font-bold text-white">Try again</button>
          </div>
        )}
        {person && (
          <>
            <ProfileView person={person} viewer={viewer} onEdit={() => setEditing(true)} />
            <PasswordCard />
            <EditProfileDialog person={person} open={editing} onOpenChange={setEditing} onSaved={onSaved} />
          </>
        )}
      </div>
    </main>
  );
}
