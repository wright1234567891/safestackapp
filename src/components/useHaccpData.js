import { useEffect, useState, useMemo } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { SOURCES } from "./haccpModel";
import { effectiveChecklists } from "./haccpEvidence";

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
    const keys = [
      ...(full
        ? Object.keys(SOURCES).filter((k) => k !== "checklistDefinitions")
        : [
            "haccpPoints",
            "haccpChecks",
            "equipment",
            "stockItems",
            "dishes",
            "completed",
          ]),
      "checklists",
      "siteTemplates",
      "templates",
    ];
    setSnapshot({
      site,
      data: {},
      states: Object.fromEntries(keys.map((k) => [k, { status: "loading" }])),
    });
    const unsubs = keys.map((key) =>
      onSnapshot(
        key === "templates"
          ? collection(db, key)
          : query(collection(db, key), where("site", "==", site)),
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
  const projected = useMemo(() => {
    if (snapshot.site !== site)
      return { data: {}, states: {}, loading: true, errors: [], cached: false };
    const internalKeys = ["checklists", "siteTemplates", "templates"];
    const required = [
      "siteTemplates",
      snapshot.data.siteTemplates?.length ? "templates" : "checklists",
    ];
    const requiredStates = required.map(
      (k) => snapshot.states[k] || { status: "loading" },
    );
    const definitionsState = {
      status: requiredStates.some((s) => s.status === "error")
        ? "error"
        : requiredStates.some((s) => s.status !== "ready")
          ? "loading"
          : "ready",
      cached: requiredStates.some((s) => s.cached),
      pending: requiredStates.some((s) => s.pending),
    };
    const states = {
      ...Object.fromEntries(
        Object.entries(snapshot.states).filter(
          ([k]) => !internalKeys.includes(k),
        ),
      ),
      checklistDefinitions: definitionsState,
    };
    const data = {
      ...Object.fromEntries(
        Object.entries(snapshot.data).filter(
          ([k]) => !internalKeys.includes(k),
        ),
      ),
      checklistDefinitions:
        definitionsState.status === "ready"
          ? effectiveChecklists(snapshot.data, site)
          : [],
    };
    return {
      site,
      data,
      states,
      loading: Object.values(states).some((s) => s.status === "loading"),
      errors: Object.keys(states).filter((k) => states[k].status === "error"),
      cached: Object.values(states).some((s) => s.cached || s.pending),
    };
  }, [snapshot, site]);
  return { ...projected, now };
}
