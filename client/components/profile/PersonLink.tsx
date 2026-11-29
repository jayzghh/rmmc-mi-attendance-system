import { isPersonId } from "@/lib/people";
import { openProfile } from "@/lib/usePeople";

/**
 * A name that opens that person's profile. If the id is not a real account id
 * (old local-only entries), it renders as plain text instead of a dead link.
 */
export default function PersonLink({
  id,
  children,
  className = "",
}: {
  id: string | null | undefined;
  children: React.ReactNode;
  className?: string;
}) {
  if (!isPersonId(id)) return <span className={className}>{children}</span>;
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        openProfile(id);
      }}
      className={`cursor-pointer text-left underline-offset-2 hover:text-[#3f51c5] hover:underline ${className}`}
      title="View profile"
    >
      {children}
    </button>
  );
}
