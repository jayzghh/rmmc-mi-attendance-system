export type FacultyCodeRecord = {
  code: string;
  department: string;
  facultyName?: string;
  membershipNumber?: string;
  school?: string;
  classCode?: string;
  subjectLoad?: string;
  createdAt?: string;
};

const facultyCodesKey = "rmmc-faculty-codes";

const defaultFacultyCode: FacultyCodeRecord = {
  code: "FAC-IT-001",
  department: "College of Information Technology",
};

function readFacultyCodes(): FacultyCodeRecord[] {
  try {
    const stored = JSON.parse(localStorage.getItem(facultyCodesKey) || "[]") as FacultyCodeRecord[];
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function writeFacultyCodes(records: FacultyCodeRecord[]) {
  localStorage.setItem(facultyCodesKey, JSON.stringify(records));
}

export function ensureDefaultFacultyCode() {
  const records = readFacultyCodes();
  if (!records.some((record) => record.code === defaultFacultyCode.code)) {
    writeFacultyCodes([...records, defaultFacultyCode]);
  }
  return defaultFacultyCode;
}

export function findFacultyCode(code: string) {
  ensureDefaultFacultyCode();
  return readFacultyCodes().find((record) => record.code === code.trim().toUpperCase()) || null;
}

export function saveFacultyCode(record: FacultyCodeRecord) {
  const records = readFacultyCodes();
  const index = records.findIndex((item) => item.code === record.code);
  if (index >= 0) records[index] = record;
  else records.push(record);
  writeFacultyCodes(records);
}

export function generateUniqueFacultyCode(department: string) {
  const records = readFacultyCodes();
  const prefix = department.replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase() || "FAC";
  let code = "";
  do {
    const suffix = Math.floor(100 + Math.random() * 900);
    code = `${prefix}-${new Date().getFullYear()}-${suffix}`;
  } while (records.some((record) => record.code === code));
  return code;
}
