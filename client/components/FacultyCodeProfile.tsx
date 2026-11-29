import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { findFacultyCode, generateUniqueFacultyCode, saveFacultyCode } from "@/lib/faculty-code";

type FacultyCodeProfileProps = {
  mode: "admin" | "instructor";
};

const adminProfileKey = "rmmc-admin-profile";
const instructorProfileKey = "rmmc-instructor-profile";

export default function FacultyCodeProfile({ mode }: FacultyCodeProfileProps) {
  const navigate = useNavigate();
  const isAdmin = mode === "admin";
  const storedAdmin = JSON.parse(localStorage.getItem(adminProfileKey) || "null") as { facultyCode?: string; department?: string } | null;
  const storedInstructor = JSON.parse(localStorage.getItem(instructorProfileKey) || "null") as { facultyCode?: string; department?: string } | null;
  const [department, setDepartment] = useState(storedAdmin?.department || storedInstructor?.department || "College of Information Technology");
  const [code, setCode] = useState(storedAdmin?.facultyCode || storedInstructor?.facultyCode || "");
  const [message, setMessage] = useState("");

  const generate = () => {
    const nextCode = generateUniqueFacultyCode(department);
    setCode(nextCode);
    setMessage("New unique faculty code generated. Save it to activate the connection.");
  };

  const saveAdmin = () => {
    const nextCode = code || generateUniqueFacultyCode(department);
    const current = JSON.parse(localStorage.getItem(adminProfileKey) || "{}") as Record<string, unknown>;
    localStorage.setItem(adminProfileKey, JSON.stringify({ ...current, department, facultyCode: nextCode }));
    saveFacultyCode({ code: nextCode, department });
    setCode(nextCode);
    setMessage("Faculty code saved successfully.");
  };

  const connectInstructor = () => {
    const record = findFacultyCode(code);
    if (!record) {
      setMessage("Faculty code not found. Ask the administrator for the correct code.");
      return;
    }
    const current = JSON.parse(localStorage.getItem(instructorProfileKey) || "{}") as Record<string, unknown>;
    localStorage.setItem(instructorProfileKey, JSON.stringify({ ...current, facultyCode: record.code, department: record.department }));
    setDepartment(record.department);
    setCode(record.code);
    setMessage("Faculty membership connected successfully.");
  };

  return (
    <main className="animate-page min-h-[calc(100vh-76px)] bg-[#faf8f4] p-5 sm:p-8">
      <div className="mx-auto max-w-3xl rounded-3xl border border-[#ebe7e1] bg-[#f7f5f0] p-6 shadow-card sm:p-10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#3f51c5]">{isAdmin ? "Administrator" : "Instructor"} profile</p>
            <h1 className="mt-2 font-display text-2xl font-extrabold">Faculty membership</h1>
            <p className="mt-1 text-sm text-[#8c877f]">{isAdmin ? "Create a unique faculty code and assign its department." : "Enter the faculty code provided by the administrator."}</p>
          </div>
          <button onClick={() => navigate(isAdmin ? "/dashboard" : "/instructor")} className="rounded-lg border border-[#d9d3ca] px-3 py-2 text-xs font-bold text-[#77736d]">Back</button>
        </div>
        <div className="mt-7 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-bold">Department<input value={department} onChange={(event) => isAdmin && setDepartment(event.target.value)} readOnly={!isAdmin} className="mt-2 w-full rounded-lg border border-[#e5ded5] bg-white p-3 text-sm outline-none focus:border-[#3f51c5] read-only:bg-[#eeeae3]" /></label>
          <label className="text-xs font-bold">Faculty code<div className="mt-2 flex gap-2"><input value={code} readOnly className="min-w-0 flex-1 rounded-lg border border-[#e5ded5] bg-[#eeeae3] p-3 text-sm text-[#77736d]" />{isAdmin && <button type="button" onClick={generate} className="rounded-lg bg-indigo-50 px-3 text-[10px] font-bold text-[#3f51c5]">Generate</button>}</div></label>
        </div>
        <div className="mt-6 flex items-center justify-between gap-3"><p className={`text-xs font-bold ${message.includes("not found") ? "text-rose-600" : "text-emerald-600"}`}>{message}</p><button onClick={isAdmin ? saveAdmin : connectInstructor} className="rounded-lg bg-[#3f51c5] px-5 py-3 text-xs font-bold text-white">{isAdmin ? "Save faculty code" : "Connect faculty code"}</button></div>
      </div>
    </main>
  );
}
