export const disciplines = Object.freeze({ dance: "Dance", music: "Music", theater: "Theater", culture: "Culture" });
export const noticeKinds = Object.freeze({ update: "General update", meeting: "Meeting notice", minutes: "Minutes of Meeting", recruitment: "Recruitment" });
export const accountStatuses = Object.freeze({ pending: "Pending", approved: "Approved", declined: "Declined", suspended: "Suspended" });
export const memberRoles = Object.freeze({ member: "Member", performer: "Performer", org_officer: "Organization Officer" });
export const officerPositions = Object.freeze([
  "President", "Vice President", "Secretary", "Assistant Secretary", "Treasurer", "Auditor",
  "Legal Matters", "Project Manager", "Public Information Officer", "Layout Artist",
  "1st Year Representative", "2nd Year Representative", "3rd Year Representative", "4th Year Representative",
]);
export const activityStatuses = Object.freeze({
  planned: "Planned", ongoing: "Ongoing", completed: "Completed", cancelled: "Cancelled",
});
export const attendanceIsOpen = (status) => status === "planned" || status === "ongoing";
export const activityKey = ({ kind, id }) => kind + "/" + id;
export const attendanceStatuses = Object.freeze({ present: "Present", late: "Late", absent: "Absent", excused: "Excused" });
export const rooms = Object.freeze({ general: "General", rehearsals: "Rehearsals" });
const timezone = "Asia/Manila";
const formats = new Map();

export function formatManila(value, options) {
  if (!value || Number.isNaN(new Date(value).valueOf())) return "";
  const key = JSON.stringify(options);
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat("en-PH", { timeZone: timezone, ...options }));
  return formats.get(key).format(new Date(value));
}

export const day = (value) => formatManila(value, { month: "short", day: "numeric", year: "numeric" });
export const clock = (value) => formatManila(value, { hour: "numeric", minute: "2-digit", hour12: true });
export const dateTime = (value) => day(value) + " · " + clock(value);

export function asLocalInput(value) {
  if (!value) return "";
  // Manila uses UTC+08:00 for the dates in this app.
  return new Date(new Date(value).valueOf() + 8 * 3600000).toISOString().slice(0, 16);
}

export function asTimestamp(value) {
  if (!value) return null;
  const date = new Date(value + ":00+08:00");
  if (Number.isNaN(date.valueOf())) throw new Error("Enter a valid Philippine date and time.");
  return date.toISOString();
}

export function escapeHTML(value) {
  const chars = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value ?? "").replace(/[&<>"']/g, (character) => chars[character]);
}

function calendarText(value) {
  return String(value).replaceAll("\\", "\\\\").replace(/\r?\n/g, "\\n").replace(/[;,]/g, "\\$&");
}

function foldCalendarLine(line) {
  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += character;
    bytes += size;
  }
  return result;
}

export function eventCalendar(event) {
  const utc = (value) => new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//YAPAC//Campus Events//EN", "BEGIN:VEVENT",
    "UID:" + event.id + "@yapac-campus", "DTSTAMP:" + utc(Date.now()),
    "DTSTART:" + utc(event.starts_at),
  ];
  if (event.ends_at) lines.push("DTEND:" + utc(event.ends_at));
  lines.push("SUMMARY:" + calendarText(event.title), "LOCATION:" + calendarText(event.venue),
    "DESCRIPTION:" + calendarText(event.description), "END:VEVENT", "END:VCALENDAR");
  return lines.map(foldCalendarLine).join("\r\n") + "\r\n";
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  const input = text.replace(/^\uFEFF/, "");

  function finishField() {
    row.push(field.trim());
    field = "";
    closedQuote = false;
  }

  function finishRow() {
    finishField();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  }

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        field += char;
      }
    } else if (char === ",") {
      finishField();
    } else if (char === "\n" || char === "\r") {
      finishRow();
      if (char === "\r" && input[i + 1] === "\n") i++;
    } else if (closedQuote) {
      if (char !== " " && char !== "\t") throw new Error("Check the quotation marks in the CSV.");
    } else if (char === '"') {
      if (field.trim()) throw new Error("Check the quotation marks in the CSV.");
      field = "";
      quoted = true;
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error("Close the quoted field in the CSV.");
  finishRow();
  return rows;
}

export function parseAccountsCsv(text) {
  const rows = parseCsv(text);
  const header = rows.shift()?.map((field) => field.toLowerCase());
  if (header?.join(",") !== "email,full_name,program,discipline") {
    throw new Error("Use these columns in order: email, full_name, program, discipline.");
  }
  if (rows.length < 1 || rows.length > 20) throw new Error("Upload 1 to 20 accounts per file.");
  const emails = new Set();
  return rows.map((fields, index) => {
    const [emailCell = "", full_name = "", program = "", activity = ""] = fields;
    const email = emailCell.toLowerCase();
    const discipline = activity.toLowerCase();
    if (fields.length !== 4 || email.length > 254 || !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)
        || !full_name || full_name.length > 100 || !program || program.length > 100
        || !Object.hasOwn(disciplines, discipline)) {
      throw new Error("Check the email, name, program, and discipline on CSV row " + (index + 2) + ".");
    }
    if (emails.has(email)) throw new Error("Duplicate email on CSV row " + (index + 2) + ".");
    emails.add(email);
    return { email, full_name, program, discipline };
  });
}

export function parseAttendanceCsv(text) {
  const rows = parseCsv(text);
  const columns = rows.shift()?.map((value) => value.toLowerCase()).join(",");
  if (columns !== "email,status,remarks" && columns !== "email,status") {
    throw new Error("Use the CSV columns email, status, and optional remarks.");
  }
  if (rows.length < 1 || rows.length > 250) throw new Error("Upload 1 to 250 attendance entries per file.");
  const length = columns === "email,status,remarks" ? 3 : 2;
  const emails = new Set();
  return rows.map((fields, index) => {
    const [address = "", rawStatus = "", remarks = ""] = fields;
    const email = address.toLowerCase();
    const status = rawStatus.toLowerCase();
    if (fields.length !== length || email.length > 254 || !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)
        || !Object.hasOwn(attendanceStatuses, status) || remarks.length > 200) {
      throw new Error("Check the email, status, and remarks on CSV row " + (index + 2) + ".");
    }
    if (emails.has(email)) throw new Error("Duplicate email on CSV row " + (index + 2) + ".");
    emails.add(email);
    return { email, status, remarks };
  });
}

export const notificationModules = Object.freeze({
  announcements: "Announcements", meetings: "Meeting notices", minutes: "Minutes of meeting",
  events: "Events", attendance: "My attendance", "chat-general": "General chat",
  "chat-rehearsals": "Rehearsals chat", account: "Account", approvals: "Account approval",
  applications: "Account management", roles: "Roles & access", "admin-attendance": "Member attendance",
  organization: "Organization chart",
});
export const notificationIcons = Object.freeze({
  announcements: "bell", meetings: "notice", minutes: "notice", events: "calendar", attendance: "attendance",
  "chat-general": "chat", "chat-rehearsals": "chat", account: "user", approvals: "user",
  applications: "accounts", roles: "user", "admin-attendance": "attendance", organization: "accounts",
});
export function notificationCount(counts, key) {
  const groups = {
    chat: ["chat-general", "chat-rehearsals"], "admin-approvals": ["approvals"],
    "admin-applications": ["applications"], "admin-roles": ["roles"],
    officer: ["approvals", "applications", "roles", "admin-attendance"],
    "admin-notices": ["announcements","meetings","minutes"],
  };
  return (groups[key] || [key]).reduce((sum, item)=>sum + (Number(counts?.[item]) || 0), 0);
}
export function safeNotificationRoute(route) {
  return /^(?:chat\/(?:general|rehearsals)|officer\/(?:approvals|applications|roles|attendance)|account|attendance|organization|announcements(?:\/(?:meeting|minutes))?|events|(?:notice|event)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(route ?? "") ? route : "home";
}
