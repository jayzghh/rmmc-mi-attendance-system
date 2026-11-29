import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { closeProfile, useOpenProfileId, usePerson, useViewer } from "@/lib/usePeople";
import ProfileView from "./ProfileView";

/** Mounted once. Opens any person's profile as a popup (from names in the inbox, People page, etc.). */
export default function ProfileViewerHost() {
  const id = useOpenProfileId();
  const viewer = useViewer();
  const { data: person, isLoading } = usePerson(id);

  return (
    <Dialog open={!!id} onOpenChange={(open) => !open && closeProfile()}>
      <DialogContent className="z-[300] max-h-[92vh] max-w-2xl overflow-y-auto border-0 bg-transparent p-0 shadow-none">
        <DialogTitle className="sr-only">Profile</DialogTitle>
        <DialogDescription className="sr-only">Profile details</DialogDescription>
        {isLoading && <div className="rounded-2xl bg-white p-10 text-center text-sm text-[#8c877f]">Loading profile…</div>}
        {!isLoading && !person && <div className="rounded-2xl bg-white p-10 text-center text-sm text-[#8c877f]">This profile isn't available.</div>}
        {person && <ProfileView person={person} viewer={viewer} compact />}
      </DialogContent>
    </Dialog>
  );
}
