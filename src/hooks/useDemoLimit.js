import { useEffect, useState } from "react";
import { projectFirestore } from "../firebase/config";
import { eventWindow } from "../utils/eventWindow";
import { useAuthContext } from "./useAuthContext";

// Free Demo events carry `demoLimits` ({photos, videos, messages}; set by the
// createEvent Cloud Function). This watches the event and how many items of
// one kind it has, so pages can show "2 of 10 photos used" and stop uploads at
// the limit. The server removes anything past the limit anyway.
//
// It also reports the event's upload / download windows (utils/eventWindow):
// `blocked` is true when an upload should be refused for either reason.
// A private event (isPublic false) is closed to everyone but its host, as the
// rules enforce (firestore.rules openToGuests).
const LIMIT_KEYS = { gallery: "photos", videos: "videos", guestbook: "messages" };

export function useDemoLimit(eventId, collectionName) {
  const { user } = useAuthContext();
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
  const uid = user && user.uid;
  const isHost =
    !!uid &&
    !!eventData &&
    [eventData.adminId, eventData.createdBy, eventData.ownerId].includes(uid);
  const privateEvent = !!eventData && eventData.isPublic === false && !isHost;
  return {
    isDemo: limit !== null,
    limit,
    count,
    reached,
    adminId,
    window: win,
    privateEvent,
    uploadsClosed: !win.uploadsOpen || privateEvent,
    downloadsClosed: !win.downloadsOpen || privateEvent,
    blocked: reached || !win.uploadsOpen || privateEvent,
  };
}
