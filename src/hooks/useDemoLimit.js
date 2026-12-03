import { useEffect, useState } from "react";
import { projectFirestore } from "../firebase/config";
import { eventWindow } from "../utils/eventWindow";

// Free Demo events carry `demoLimits` ({photos, videos, messages}; set by the
// createEvent Cloud Function). This watches the event and how many items of
// one kind it has, so pages can show "2 of 3 photos used" and stop uploads at
// the limit. The server removes anything past the limit anyway.
//
// It also reports the event's upload / download windows (utils/eventWindow):
// `blocked` is true when an upload should be refused for either reason.
const LIMIT_KEYS = { gallery: "photos", videos: "videos", guestbook: "messages" };

export function useDemoLimit(eventId, collectionName) {
  const [limits, setLimits] = useState(null);
  const [adminId, setAdminId] = useState(null);
  const [eventData, setEventData] = useState(null);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!eventId) return undefined;
    return projectFirestore
      .collection("events")
      .doc(eventId)
      .onSnapshot(
        (snap) => {
          const data = snap.exists ? snap.data() : {};
          setLimits(data.demoLimits || null);
          setAdminId(data.adminId || null);
          setEventData(snap.exists ? data : null);
        },
        () => {
          setLimits(null);
          setEventData(null);
        },
      );
  }, [eventId]);

  const key = LIMIT_KEYS[collectionName];
  const raw = limits ? Number(limits[key]) : NaN;
  const limit = Number.isFinite(raw) ? raw : null;

  useEffect(() => {
    if (!eventId || limit === null) return undefined;
    return projectFirestore
      .collection(collectionName)
      .where("eventId", "==", eventId)
      .onSnapshot(
        // Items the host deleted (soft-deleted guestbook messages) don't count.
        (snap) =>
          setCount(
            snap.docs.filter((d) => {
              const data = d.data();
              return data.deleted !== true && data.isDeleted !== true;
            }).length
          ),
        () => {},
      );
  }, [eventId, collectionName, limit]);

  const reached = limit !== null && count >= limit;
  const win = eventWindow(eventData);
  return {
    isDemo: limit !== null,
    limit,
    count,
    reached,
    adminId,
    window: win,
    uploadsClosed: !win.uploadsOpen,
    downloadsClosed: !win.downloadsOpen,
    blocked: reached || !win.uploadsOpen,
  };
}
