import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { SOURCES } from "./haccpModel";

export default function useHaccpData(site, full = false) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  const [snapshot, setSnapshot] = useState({
    site: null,
    data: {},
    states: {},
  });
  useEffect(() => {
    if (!site) return;
    let active = true;
    const keys = full
      ? Object.keys(SOURCES)
      : ["haccpPoints", "haccpChecks", "equipment", "stockItems", "dishes"];
    setSnapshot({
      site,
      data: {},
      states: Object.fromEntries(keys.map((k) => [k, { status: "loading" }])),
    });
    const unsubs = keys.map((key) =>
      onSnapshot(
        query(collection(db, key), where("site", "==", site)),
        { includeMetadataChanges: true },
        (snap) => {
          if (!active) return;
          setNow(new Date());
          setSnapshot((old) => ({
            ...old,
            data: {
              ...old.data,
              [key]: snap.docs.map((d) => ({ ...d.data(), id: d.id })),
            },
            states: {
              ...old.states,
              [key]: {
                status: "ready",
                cached: !!snap.metadata?.fromCache,
                pending: !!snap.metadata?.hasPendingWrites,
              },
            },
          }));
        },
        () => {
          if (active)
            setSnapshot((old) => ({
              ...old,
              data: { ...old.data, [key]: [] },
              states: { ...old.states, [key]: { status: "error" } },
            }));
        },
      ),
    );
    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [site, full]);
  if (snapshot.site !== site)
    return {
      data: {},
      states: {},
      loading: true,
      errors: [],
      cached: false,
      now,
    };
  return {
    ...snapshot,
    now,
    loading: Object.values(snapshot.states).some((s) => s.status === "loading"),
    errors: Object.keys(snapshot.states).filter(
      (k) => snapshot.states[k].status === "error",
    ),
    cached: Object.values(snapshot.states).some((s) => s.cached || s.pending),
  };
}
