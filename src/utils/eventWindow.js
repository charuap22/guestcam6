// Upload / download windows of an event, as the Firestore and Storage rules
// enforce them (see functions/windows.js and firestore.rules):
//   uploadsCloseAt - photos, videos and guestbook messages can be added until then
//   siteCloses     - they can be seen and downloaded until then
// null = never closes; the Free Demo (demoLimits) never closes. Events from
// before uploadsCloseAt existed use siteCloses; events with no usable
// siteCloses close 365 days after createdAt.

const DAY = 86400000;

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

function isTimestamp(value) {
  return !!value && (typeof value.toDate === "function" || value instanceof Date);
}

function closeTime(event, field) {
  if (field in event && (event[field] === null || isTimestamp(event[field]))) {
    return toDate(event[field]);
  }
  if (isTimestamp(event.siteCloses)) return toDate(event.siteCloses);
  if (isTimestamp(event.createdAt)) {
    return new Date(toDate(event.createdAt).getTime() + 365 * DAY);
  }
  return null;
}

export function eventWindow(event, now = new Date()) {
  if (!event) {
    return {
      uploadsCloseAt: null,
      downloadsCloseAt: null,
      uploadsOpen: true,
      downloadsOpen: true,
      known: false,
    };
  }
  const neverCloses = event.demoLimits !== undefined && event.demoLimits !== null;
  const downloadsCloseAt = neverCloses ? null : closeTime(event, "siteCloses");
  let uploadsCloseAt = neverCloses ? null : closeTime(event, "uploadsCloseAt");
  if (downloadsCloseAt && (!uploadsCloseAt || downloadsCloseAt < uploadsCloseAt)) {
    uploadsCloseAt = downloadsCloseAt;
  }
  return {
    uploadsCloseAt,
    downloadsCloseAt,
    uploadsOpen: !uploadsCloseAt || now < uploadsCloseAt,
    downloadsOpen: !downloadsCloseAt || now < downloadsCloseAt,
    known: true,
  };
}

// The event's day is over (dateOfEvent is midnight UTC of that day). From then
// on the host can't delete or archive it, or move its date (firestore.rules
// eventHappened), so a used event can't be swapped for a new one.
export function eventHappened(event, now = new Date()) {
  const day = toDate(event?.dateOfEvent);
  return !!day && now.getTime() > day.getTime() + DAY;
}

export const HAPPENED_NOTE =
  "This event has taken place, so it can't be deleted. Contact support if you need it removed.";

const DAY_FORMAT = { year: "numeric", month: "short", day: "numeric" };

export function formatWindowDate(date) {
  if (!date) return "Never";
  return date.toLocaleDateString(undefined, DAY_FORMAT);
}

// The event date (or any Firestore date) in the same style as the windows.
export function formatDay(value) {
  const date = toDate(value);
  if (date) return date.toLocaleDateString(undefined, DAY_FORMAT);
  return typeof value === "string" ? value : "";
}
