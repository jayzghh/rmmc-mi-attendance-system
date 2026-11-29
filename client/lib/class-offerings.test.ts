import { beforeEach, describe, expect, it, vi } from "vitest";

const fns = vi.hoisted(() => ({
  createClass: vi.fn(),
  addStudentsToClassDb: vi.fn(),
  fetchRosterLinks: vi.fn(),
  fetchStudents: vi.fn(),
  fetchSubjects: vi.fn(),
  fetchClasses: vi.fn(),
  detectAcademicCapabilities: vi.fn(),
}));

const supabaseMock = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: supabaseMock,
}));

vi.mock("@/lib/academic", () => ({
  addStudentsToClassDb: fns.addStudentsToClassDb,
  connectWithAssignmentCodeDb: vi.fn(),
  createClass: fns.createClass,
  deleteClassCascade: vi.fn(),
  detectAcademicCapabilities: fns.detectAcademicCapabilities,
  enrichClass: vi.fn(),
  fetchClasses: fns.fetchClasses,
  fetchRosterLinks: fns.fetchRosterLinks,
  fetchSessions: vi.fn(),
  fetchRecordsBySessionIds: vi.fn(),
  fetchStudents: fns.fetchStudents,
  fetchSubjects: fns.fetchSubjects,
  generateAssignmentCodeDb: vi.fn(),
  updateClassFields: vi.fn(),
  academyKeys: { all: ["academy"] },
}));

import {
  buildImportPreview,
  confirmImportPreview,
  mapRowKeys,
  normalizeHeader,
  parseCSVText,
} from "./class-offerings";

const CAPS = {
  classInstructorColumn: false,
  assignmentCodeColumn: false,
  classSetColumn: true,
  classActiveColumn: false,
};

function previewFor(students: Array<{ studentId: string; studentName: string }>) {
  return {
    classes: [
      {
        key: "IT305|CN-2027-004|2026–2027|1ST SEMESTER|3RD YEAR|C",
        subjectCode: "IT305",
        subjectName: "Database Management Systems",
        cn: "CN-2027-004",
        academicYear: "2026–2027",
        semester: "1st Semester",
        yearLevel: "3rd Year",
        set: "C",
        room: "LAB1",
        day: "Friday",
        startTime: "1:00 PM",
        endTime: "4:00 PM",
        students,
        isNew: true,
        existingClassId: null,
      },
    ],
    totalStudents: students.length,
    errors: [],
    warnings: [],
  };
}

describe("confirmImportPreview idempotency and verification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fns.detectAcademicCapabilities.mockResolvedValue(CAPS);
    fns.fetchClasses.mockResolvedValue([]);
    fns.fetchSubjects.mockResolvedValue([]);
    fns.fetchStudents.mockResolvedValue([]);
    fns.fetchRosterLinks.mockResolvedValue([]);
    supabaseMock.from.mockReturnValue({
      select: vi.fn().mockReturnValue({
        in: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    });
  });

  it("reuses the class created by a previous failed attempt instead of duplicating", async () => {
    // First attempt created the class (cls-9) but roster linking is unverified.
    fns.fetchClasses.mockResolvedValue([
      {
        id: "cls-9",
        subject_id: "sub-1",
        academic_year: "2026–2027",
        semester: "1st Semester",
        year_level: "3rd Year",
        set_name: "C",
        cn: "CN-2027-004",
        room: "LAB1",
        day: "Friday",
        start_time: "1:00 PM",
        end_time: "4:00 PM",
        created_by: "admin-1",
      },
    ]);
    fns.fetchSubjects.mockResolvedValue([{ id: "sub-1", subject_code: "IT305", subject_name: "Database Management Systems" }]);
    fns.addStudentsToClassDb.mockResolvedValue({ added: 1, skipped: 0, linked: 1, failed: [] });
    fns.fetchStudents.mockResolvedValue([{ id: "stu-1", student_number: "202600001", full_name: "Ana Santos" }]);
    fns.fetchRosterLinks.mockResolvedValue([{ id: "l1", class_id: "cls-9", student_id: "stu-1" }]);

    const result = await confirmImportPreview(
      previewFor([{ studentId: "202600001", studentName: "Ana Santos" }]),
      "admin-1"
    );
    expect(fns.createClass).not.toHaveBeenCalled();
    expect(result.classesCreated).toBe(0);
    expect(result.classesUpdated).toBe(1);
    expect(result.studentsAdded).toBe(1);
    expect(result.studentsFailed).toEqual([]);
  });

  it("creates the class when no natural-key match exists", async () => {
    fns.createClass.mockResolvedValue({ id: "cls-new" });
    fns.addStudentsToClassDb.mockResolvedValue({ added: 2, skipped: 0, linked: 2, failed: [] });
    fns.fetchStudents.mockResolvedValue([
      { id: "stu-1", student_number: "202600001", full_name: "Ana Santos" },
      { id: "stu-2", student_number: "202600002", full_name: "Jose Reyes" },
    ]);
    fns.fetchRosterLinks.mockResolvedValue([
      { id: "l1", class_id: "cls-new", student_id: "stu-1" },
      { id: "l2", class_id: "cls-new", student_id: "stu-2" },
    ]);

    const result = await confirmImportPreview(
      previewFor([
        { studentId: "202600001", studentName: "Ana Santos" },
        { studentId: "202600002", studentName: "Jose Reyes" },
      ]),
      "admin-1"
    );
    expect(fns.createClass).toHaveBeenCalledTimes(1);
    expect(result.classesCreated).toBe(1);
    expect(result.studentsFailed).toEqual([]);
  });

  it("names unverified rows instead of claiming success", async () => {
    fns.createClass.mockResolvedValue({ id: "cls-new" });
    fns.addStudentsToClassDb.mockResolvedValue({ added: 0, skipped: 0, linked: 0, failed: ["202600007"] });
    fns.fetchStudents.mockResolvedValue([]);
    fns.fetchRosterLinks.mockResolvedValue([]);

    const result = await confirmImportPreview(
      previewFor([{ studentId: "202600007", studentName: "Ghost Row" }]),
      "admin-1"
    );
    expect(result.studentsAdded).toBe(0);
    expect(result.studentsFailed).toContain("202600007");
  });

  it("rejects rows missing required Set/Year with exact row numbers", () => {
    const preview = buildImportPreview([
      { "Subject Code": "IT305", "Subject Name": "Database Management Systems", "Student ID": "202600001", "Student Name": "Ana Santos", Set: "", "Year Level": "3rd Year" },
      { "Subject Code": "IT305", "Subject Name": "Database Management Systems", "Student ID": "202600002", "Student Name": "Jose Reyes", Set: "C", "Year Level": "" },
    ]);
    expect(preview.classes).toEqual([]);
    expect(preview.errors.join(" ")).toContain("Missing Set");
    expect(preview.errors.join(" ")).toContain("Missing Year Level");
  });

  it("parses the documented CSV shape without inventing values", () => {
    const rows = parseCSVText('"Subject Code","Student ID"\n"IT305","202600001"\n');
    expect(rows).toEqual([{ "Subject Code": "IT305", "Student ID": "202600001" }]);
  });

  describe("student roster header mapping and validation", () => {
    it("recognizes 30 students with 'Student Number' and 'Student Name' headers", () => {
      const rawRows: Record<string, string>[] = [];
      for (let i = 1; i <= 30; i++) {
        rawRows.push({
          "Student Number": `2026${String(i).padStart(5, "0")}`,
          "Student Name": `Student ${i}`,
        });
      }

      const students: Array<{ studentId: string; studentName: string }> = [];
      for (const raw of rawRows) {
        const row = mapRowKeys(raw);
        const studentId = (row.studentId || "").trim();
        const studentName = (row.studentName || "").trim();
        if (studentId && studentName) {
          students.push({ studentId, studentName });
        }
      }

      expect(students).toHaveLength(30);
      expect(students[0].studentId).toBe("202600001");
      expect(students[0].studentName).toBe("Student 1");
      expect(students[29].studentId).toBe("202600030");
      expect(students[29].studentName).toBe("Student 30");
    });

    it("recognizes 30 students with 'student_number' and 'student_name' headers", () => {
      const rawRows: Record<string, string>[] = [];
      for (let i = 1; i <= 30; i++) {
        rawRows.push({
          "student_number": `2026${String(i).padStart(5, "0")}`,
          "student_name": `Student ${i}`,
        });
      }

      const students: Array<{ studentId: string; studentName: string }> = [];
      for (const raw of rawRows) {
        const row = mapRowKeys(raw);
        const studentId = (row.studentId || "").trim();
        const studentName = (row.studentName || "").trim();
        if (studentId && studentName) {
          students.push({ studentId, studentName });
        }
      }

      expect(students).toHaveLength(30);
      expect(students[0].studentId).toBe("202600001");
      expect(students[0].studentName).toBe("Student 1");
    });

    it("ignores empty rows and rejects invalid rows missing student number or name", () => {
      const mixedRows = [
        { "Student Number": "", "Student Name": "" },
        { "Student Number": "   ", "Student Name": "   " },
        { "Student Number": "202600001", "Student Name": "" },
        { "Student Number": "", "Student Name": "No ID Student" },
        { "student_number": "202600002", "student_name": "Valid Student" },
      ];

      const students: Array<{ studentId: string; studentName: string }> = [];
      for (const raw of mixedRows) {
        const row = mapRowKeys(raw);
        const studentId = (row.studentId || "").trim();
        const studentName = (row.studentName || "").trim();
        if (studentId && studentName) {
          students.push({ studentId, studentName });
        }
      }

      expect(students).toHaveLength(1);
      expect(students[0]).toEqual({
        studentId: "202600002",
        studentName: "Valid Student",
      });
    });

    it("maps common header aliases safely without false positives", () => {
      expect(mapRowKeys({ "student id": "S1", "student name": "N1" })).toMatchObject({ studentId: "S1", studentName: "N1" });
      expect(mapRowKeys({ "Student No.": "S2", "Full Name": "N2" })).toMatchObject({ studentId: "S2", studentName: "N2" });
      expect(mapRowKeys({ "learner id": "S3", "Learner Name": "N3" })).toMatchObject({ studentId: "S3", studentName: "N3" });
    });
  });
});
