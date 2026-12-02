import { useEffect, useState } from "react";
import { projectFirestore } from "../firebase/config";

// How many events (Main Gallery + albums) the host's package allows and how
// many they have, read straight from Firestore so it's ready as soon as the
// page loads (no Cloud Function start-up wait). Same rule as
// functions/events.js: allowed = 1 + products/{planId}.metadata.albums
// (0 when unset), archived events don't count. The createEvent function
// still enforces the limit when an event is created.
//
// Returns null while loading.
export function useEventAllowance(uid) {
  const [userDoc, setUserDoc] = useState(undefined);
  const [product, setProduct] = useState(undefined);
  const [events, setEvents] = useState(undefined);

  useEffect(() => {
    if (!uid) return undefined;
    return projectFirestore
      .collection("users")
      .doc(uid)
      .onSnapshot(
        (snap) => setUserDoc(snap.exists ? snap.data() : null),
        () => setUserDoc(null)
      );
  }, [uid]);

  const userLoaded = userDoc !== undefined;
  const planId =
    userDoc && typeof userDoc.planId === "string" && !userDoc.planId.includes("/")
      ? userDoc.planId
      : null;

  useEffect(() => {
    if (!userLoaded) return undefined;
    if (!planId) {
      setProduct(null);
      return undefined;
    }
    setProduct(undefined);
    return projectFirestore
      .collection("products")
      .doc(planId)
      .onSnapshot(
        (snap) => setProduct(snap.exists ? snap.data() : null),
        () => setProduct(null)
      );
  }, [userLoaded, planId]);

  useEffect(() => {
    if (!uid) return undefined;
    return projectFirestore
      .collection("events")
      .where("adminId", "==", uid)
      .onSnapshot(
        (snap) => setEvents(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
        () => setEvents([])
      );
  }, [uid]);

  if (!uid || !userLoaded || events === undefined || product === undefined) {
    return null;
  }

  const albums = Number(((product || {}).metadata || {}).albums);
  const allowed = product
    ? 1 + (Number.isFinite(albums) && albums >= 0 ? Math.floor(albums) : 0)
    : 0;
  const live = events.filter((e) => e.deleted !== true);

  return {
    planId: product ? planId : null,
    planName: product ? product.name || (userDoc && userDoc.planName) || "" : null,
    allowed,
    used: live.length,
    canCreate: allowed > live.length,
    events: live.map((e) => ({
      id: e.id,
      eventName: e.eventName || "",
      isMainGallery: e.isMainGallery === true,
    })),
  };
}
