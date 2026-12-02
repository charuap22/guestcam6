import { createContext, useReducer, useCallback, useMemo } from "react";

export const EventContext = createContext();

// The host's last selected event (Main Gallery or an album) is remembered in
// this browser, so the dashboard and navbar open on it next time.
const STORAGE_KEY = "guestpov.selectedEventId";

const readStored = () => {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || "";
  } catch (e) {
    return "";
  }
};

const eventReducer = (state, action) => {
  switch (action.type) {
    case "CHANGE_EVENT":
      return { ...state, eventId: action.payload };
    default:
      return state;
  }
};

export function EventProvider({ children }) {
  const [state, dispatch] = useReducer(eventReducer, { eventId: readStored() });

  // ✅ Memoize to prevent function identity changes
  const changeEvent = useCallback((eventId) => {
    dispatch({ type: "CHANGE_EVENT", payload: eventId });
    try {
      if (eventId) window.localStorage.setItem(STORAGE_KEY, eventId);
    } catch (e) {
      // private mode / storage blocked: selection just isn't remembered
    }
  }, []);

  // ✅ Memoize the provided value so React doesn't re-render all consumers unnecessarily
  const value = useMemo(
    () => ({
      ...state,
      changeEvent,
    }),
    [state, changeEvent]
  );

  return (
    <EventContext.Provider value={value}>{children}</EventContext.Provider>
  );
}

// Which of the host's events to show: the one they picked (if it's still
// theirs and not archived), else the Main Gallery, else the oldest.
export function pickOwnerEvent(userEvents, preferredId) {
  const events = (userEvents || []).filter((e) => e && e.deleted !== true);
  if (!events.length) return null;
  const millis = (ts) => (ts && typeof ts.toMillis === "function" ? ts.toMillis() : 0);
  const oldest = [...events].sort((a, b) => millis(a.createdAt) - millis(b.createdAt))[0];
  return (
    events.find((e) => e.id === preferredId) ||
    events.find((e) => e.isMainGallery) ||
    oldest
  );
}
