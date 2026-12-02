import { useEffect, useState } from "react";
import { planFeatureLines } from "../utils/planFeatures";
import { projectFirestore } from "../firebase/config";

// How many events (Main Gallery + albums) the host's package allows and how
// many they have, read straight from Firestore so it's ready as soon as the
// page loads (no Cloud Function start-up wait). Same rule as
// functions/events.js: allowed = 1 + products/{planId}.metadata.albums
// (0 when unset). Every event ever created counts, archived or deleted ones
// too (users/{uid}.eventsCreated), so deleting doesn't free a slot. The
// createEvent function enforces the limit when an event is created.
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

  const metadata = (product || {}).metadata || {};
  const albums = Number(metadata.albums);
  // Plan feature lines (feature_1, feature_2, …), as on the pricing page.
  const features = planFeatureLines(metadata);
  const isDemo = planId === "demo";
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
  const allowed = product
    ? 1 + (Number.isFinite(albums) && albums >= 0 ? Math.floor(albums) : 0)
    : 0;
  const live = events.filter((e) => e.deleted !== true);
  const used = Math.max(events.length, Number(userDoc && userDoc.eventsCreated) || 0);

  return {
    planId: product ? planId : null,
    planName: product ? product.name || (userDoc && userDoc.planName) || "" : null,
    allowed,
    used,
    canCreate: allowed > used,
    features,
    isDemo,
    demoLimits: isDemo
      ? {
          photos: num(metadata.limit_photos, 3),
          videos: num(metadata.limit_videos, 1),
          messages: num(metadata.limit_messages, 1),
        }
      : null,
    subscribedOn: (userDoc && userDoc.subscribedOn) || null,
    events: live.map((e) => ({
      id: e.id,
      eventName: e.eventName || "",
      isMainGallery: e.isMainGallery === true,
    })),
  };
}
