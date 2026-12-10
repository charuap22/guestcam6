// Guestbook → CSV (the host's "Download CSV" on the guestbook page).

const toDate = (ts) => {
  if (!ts) return null;
  if (typeof ts.toDate === "function") return ts.toDate();
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
};

const pad = (n) => String(n).padStart(2, "0");

// One CSV cell. Text a guest typed that starts with = + - @ (or a tab /
// carriage return) would run as a formula in Excel / Sheets, so it is
// prefixed with ' to keep it plain text.
export const csvCell = (value) => {
  let s = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const TYPE_LABEL = { text: "Message", image: "Photo", video: "Video" };

export const guestbookCsv = (messages) => {
  const header = ["Date", "Time", "Name", "Type", "Message", "Photo / video link"];
  const rows = (messages || [])
    .filter((m) => m && !m.deleted)
    .map((m) => {
      const d = toDate(m.createdAt);
      return [
        d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : "",
        d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "",
        m.displayName || "Guest",
        TYPE_LABEL[m.type] || m.type || "",
        m.content || "",
        m.mediaUrl || "",
      ];
    });
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
};

export const csvFileName = (eventName) => {
  const slug = String(eventName || "event")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `guestbook-${slug || "event"}.csv`;
};

// Saves the CSV in the browser. The BOM makes Excel read it as UTF-8
// (names with accents, emoji).
export const downloadGuestbookCsv = (messages, eventName) => {
  const blob = new Blob(["﻿", guestbookCsv(messages)], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = csvFileName(eventName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
