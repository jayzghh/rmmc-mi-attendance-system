import { describe, expect, it } from "vitest";
import {
  BIO_MAX,
  IMAGE_MAX_BYTES,
  buildProfilePatch,
  canSeeEmail,
  cleanBio,
  departmentText,
  displayName,
  filterPeople,
  initialsOf,
  isPersonId,
  mediaPath,
  roleLabel,
  validateImageFile,
  visiblePeople,
  type Person,
  type Viewer,
} from "./people";

const mk = (over: Partial<Person>): Person => ({
  id: "00000000-0000-4000-8000-000000000001",
  full_name: "Ana Cruz",
  username: "ana",
  email: "ana@x.edu",
  role: "instructor",
  avatar_url: null,
  cover_url: null,
  bio: null,
  department_id: "d1",
  account_status: "active",
  created_at: null,
  last_login_at: null,
  ...over,
});

const topAdmin: Viewer = { id: "top", isAdmin: true, isTopAdmin: true, departmentId: null };
const deptAdmin: Viewer = { id: "da", isAdmin: true, isTopAdmin: false, departmentId: "d1" };
const teacher: Viewer = { id: "t1", isAdmin: false, isTopAdmin: false, departmentId: "d1" };

describe("small helpers", () => {
  it("makes initials and names", () => {
    expect(initialsOf("Ana Maria Cruz")).toBe("AC");
    expect(initialsOf("  ")).toBe("?");
    expect(displayName({ full_name: " ", username: "ana", email: "a@b.c" })).toBe("ana");
    expect(displayName({ full_name: null, username: null, email: "zed@b.c" })).toBe("zed");
    expect(roleLabel("admin")).toBe("Administrator");
    expect(roleLabel("instructor")).toBe("Instructor");
    expect(roleLabel(null)).toBe("Member");
  });

  it("only accepts real ids", () => {
    expect(isPersonId("00000000-0000-4000-8000-000000000001")).toBe(true);
    expect(isPersonId("admin:someone@x.edu")).toBe(false);
    expect(isPersonId(null)).toBe(false);
  });

  it("shows the right department text", () => {
    const nameOf = (id: string | null | undefined) => (id === "d1" ? "BS IT" : "");
    expect(departmentText({ role: "instructor", department_id: "d1" }, nameOf)).toBe("BS IT");
    expect(departmentText({ role: "admin", department_id: null }, nameOf)).toBe("All departments");
    expect(departmentText({ role: "instructor", department_id: null }, nameOf)).toBe("No department yet");
  });
});

describe("pictures", () => {
  it("accepts jpg/png/webp up to 3 MB", () => {
    expect(validateImageFile({ type: "image/png", size: 1000 })).toBeNull();
    expect(validateImageFile({ type: "image/webp", size: IMAGE_MAX_BYTES })).toBeNull();
  });
  it("rejects other types, big files and nothing", () => {
    expect(validateImageFile({ type: "image/gif", size: 10 })).toMatch(/JPG, PNG or WebP/);
    expect(validateImageFile({ type: "image/jpeg", size: IMAGE_MAX_BYTES + 1 })).toMatch(/too big/);
    expect(validateImageFile(null)).toMatch(/Choose/);
  });
  it("puts uploads in the user's own folder", () => {
    expect(mediaPath("u1", "avatar", "image/png", 5)).toBe("u1/avatar-5.png");
    expect(mediaPath("u1", "cover", "image/jpeg", 5)).toBe("u1/cover-5.jpg");
  });
});

describe("profile patch", () => {
  it("sends only the editable columns and keeps first/last name in step", () => {
    const patch = buildProfilePatch({ full_name: "  Ana   de la Cruz ", bio: " hi ", avatar_url: "u", cover_url: null });
    expect(patch).toEqual({ full_name: "Ana de la Cruz", first_name: "Ana", last_name: "de la Cruz", bio: "hi", avatar_url: "u", cover_url: null });
    expect(buildProfilePatch({ full_name: "Cher" })).toEqual({ full_name: "Cher", first_name: "Cher" });
    expect(Object.keys(buildProfilePatch({ bio: "x" }))).toEqual(["bio"]);
  });
  it("refuses an empty name and trims a long bio; empty bio becomes null", () => {
    expect(() => buildProfilePatch({ full_name: "   " })).toThrow("Name cannot be empty.");
    expect(cleanBio("x".repeat(500))).toHaveLength(BIO_MAX);
    expect(buildProfilePatch({ bio: "   " }).bio).toBeNull();
  });
});

describe("who can see whom", () => {
  const people = [
    mk({ id: "top", role: "admin", department_id: null, full_name: "Top Admin" }),
    mk({ id: "da", role: "admin", department_id: "d1", full_name: "Dept Admin" }),
    mk({ id: "t1", full_name: "Teacher One" }),
    mk({ id: "t2", full_name: "Teacher Two" }),
    mk({ id: "t3", full_name: "Other Dept", department_id: "d2" }),
    mk({ id: "x", role: null, full_name: "No Role" }),
  ];

  it("top admin sees every admin and instructor", () => {
    expect(visiblePeople(topAdmin, people).map((p) => p.id)).toEqual(["top", "da", "t1", "t2", "t3"]);
  });
  it("an instructor sees admins and same-department colleagues, not other departments", () => {
    expect(visiblePeople(teacher, people).map((p) => p.id)).toEqual(["top", "da", "t1", "t2"]);
  });
  it("a department admin does not see other departments' instructors", () => {
    expect(visiblePeople(deptAdmin, people).map((p) => p.id)).not.toContain("t3");
  });
  it("email shows to admins and to yourself only", () => {
    expect(canSeeEmail(topAdmin, "t1")).toBe(true);
    expect(canSeeEmail(teacher, "t1")).toBe(true);
    expect(canSeeEmail(teacher, "t2")).toBe(false);
  });
});

describe("search", () => {
  const people = [mk({ id: "1", full_name: "Zed" }), mk({ id: "2", full_name: "Ana", username: "anac" }), mk({ id: "3", full_name: "Boss", role: "admin" })];
  it("sorts by name and filters by text and role", () => {
    expect(filterPeople(people, "", "all").map((p) => p.id)).toEqual(["2", "3", "1"]);
    expect(filterPeople(people, "anac", "all").map((p) => p.id)).toEqual(["2"]);
    expect(filterPeople(people, "", "admin").map((p) => p.id)).toEqual(["3"]);
  });
});
