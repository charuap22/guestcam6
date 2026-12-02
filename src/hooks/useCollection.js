// src/hooks/useCollection.js
import { useEffect, useState, useMemo } from "react";
import { projectFirestore } from "../firebase/config";

export const useCollection = (collection, _query, _orderBy) => {
  const [documents, setDocuments] = useState(null);
  const [error, setError] = useState(null);
  const [isPending, setIsPending] = useState(false);

  // Callers pass new array literals on every render, so compare by value:
  // the listener restarts only when the query really changes (e.g. the page
  // switched to another event/album), not on every render. (Keeping the
  // first query forever made album switching show the old album's photos.)
  const queryKey = JSON.stringify(_query ?? null);
  const orderKey = JSON.stringify(_orderBy ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const query = useMemo(() => _query, [queryKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const orderBy = useMemo(() => _orderBy, [orderKey]);

  useEffect(() => {
    // If no collection or no valid query (we call hook unconditionally from component),
    // we just return empty state rather than attempting an invalid Firestore query.
    if (!collection) {
      setDocuments([]);
      setIsPending(false);
      setError(null);
      return;
    }

    let ref = projectFirestore.collection(collection);

    // If a query was passed as an array like ["eventId", "==", id]
    if (query && Array.isArray(query) && query.length === 3) {
      // guard: don't run a where if the value (3rd item) is undefined/null
      const value = query[2];
      if (value === undefined || value === null) {
        // no valid filter value yet — return empty results until value exists
        setDocuments([]);
        setIsPending(false);
        setError(null);
        return;
      }
      ref = ref.where(...query);
    }

    if (orderBy && Array.isArray(orderBy) && orderBy.length >= 1) {
      ref = ref.orderBy(...orderBy);
    }

    // Don't keep showing the previous query's results while the new ones load.
    setDocuments(null);
    setIsPending(true);

    const unsubscribe = ref.onSnapshot(
      (snapshot) => {
        const results = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
        setDocuments(results);
        setIsPending(false);
        setError(null);
      },
      (err) => {
        // Surface the real error so debugging is possible
        console.error("useCollection onSnapshot error:", err);
        // If Firestore tells us index is required, include message (console link is clickable)
        if (
          err?.code === "failed-precondition" &&
          err.message?.includes("index")
        ) {
          setError("Firestore index required: " + err.message);
        } else if (
          err?.code === "permission-denied" ||
          (err.message &&
            err.message.includes("Missing or insufficient permissions"))
        ) {
          setError("Permission error: " + err.message);
        } else {
          setError(err.message || "could not fetch the data");
        }
        setIsPending(false);
      }
    );

    return () => unsubscribe();
  }, [collection, query, orderBy]);

  return { documents, error, isPending };
};
