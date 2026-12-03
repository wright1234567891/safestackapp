import { useEffect, useState, useCallback, useRef } from "react";
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  onSnapshot,
  getDocs,
} from "firebase/firestore";
import { db } from "../firebase";
import { processEquipment } from "./cookingModel.js";
const size = 40;
const rows = (s) => s.docs.map((d) => ({ ...d.data(), id: d.id }));
export default function useCookingLog(site) {
  const head = useRef(null),
    venue = useRef(site);
  venue.current = site;
  const [snapshot, setSnapshot] = useState({
      site: null,
      equipment: [],
      methods: [],
      recent: [],
      open: [],
      states: {},
    }),
    [older, setOlder] = useState([]),
    [cursor, setCursor] = useState(null),
    [more, setMore] = useState(false),
    [paging, setPaging] = useState(false),
    [pageError, setPageError] = useState(""),
    [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!site) return;
    let active = true;
    head.current = null;
    setPaging(false);
    setOlder([]);
    setCursor(null);
    setMore(false);
    setPageError("");
    setSnapshot({
      site,
      equipment: [],
      methods: [],
      recent: [],
      open: [],
      states: Object.fromEntries(
        ["equipment", "methods", "recent", "open"].map((k) => [
          k,
          { loading: true },
        ]),
      ),
    });
    const specs = {
      equipment: query(collection(db, "equipment"), where("site", "==", site)),
      methods: query(collection(db, "haccpPoints"), where("site", "==", site)),
      recent: query(
        collection(db, "haccpChecks"),
        where("site", "==", site),
        where("recordType", "==", "PROCESS_CHECK"),
        orderBy("checkedAt", "desc"),
        limit(size),
      ),
      open: query(
        collection(db, "haccpChecks"),
        where("site", "==", site),
        where("recordType", "==", "PROCESS_CHECK"),
        where("processState", "==", "OPEN"),
      ),
    };
    const unsub = Object.entries(specs).map(([key, q]) =>
      onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snap) => {
          if (!active) return;
          const items = rows(snap);
          setSnapshot((old) => ({
            ...old,
            [key]: items,
            states: {
              ...old.states,
              [key]: {
                loading: false,
                cached: !!snap.metadata?.fromCache,
                pending: !!snap.metadata?.hasPendingWrites,
                error: "",
              },
            },
          }));
          if (key === "recent") {
            const keyIds = snap.docs.map((d) => d.id).join("|");
            if (head.current !== keyIds) {
              head.current = keyIds;
              setCursor(snap.docs.at(-1) || null);
              setMore(snap.docs.length === size);
              setOlder([]);
            }
          }
        },
        (error) => {
          if (active)
            setSnapshot((old) => ({
              ...old,
              states: {
                ...old.states,
                [key]: {
                  loading: false,
                  error: error.message || "Data unavailable",
                },
              },
            }));
        },
      ),
    );
    return () => {
      active = false;
      unsub.forEach((f) => f());
    };
  }, [site]);
  const loadMore = useCallback(async () => {
    if (paging || !cursor || !more) return;
    setPaging(true);
    setPageError("");
    try {
      const snap = await getDocs(
        query(
          collection(db, "haccpChecks"),
          where("site", "==", site),
          where("recordType", "==", "PROCESS_CHECK"),
          orderBy("checkedAt", "desc"),
          startAfter(cursor),
          limit(size),
        ),
      );
      if (venue.current !== site) return;
      setOlder((old) => [...old, ...rows(snap)]);
      setCursor(snap.docs.at(-1) || cursor);
      setMore(snap.docs.length === size);
    } catch (e) {
      if (venue.current === site)
        setPageError(e.message || "Could not load older records.");
    } finally {
      if (venue.current === site) setPaging(false);
    }
  }, [site, cursor, more, paging]);
  const ready = snapshot.site === site,
    states = ["equipment", "methods"].map(
      (k) => snapshot.states[k] || { loading: true },
    ),
    loading = !ready || states.some((s) => s.loading),
    errors = states.map((s) => s.error).filter(Boolean),
    cached = states.some((s) => s.cached || s.pending);
  return {
    equipment: ready ? snapshot.equipment.filter(processEquipment) : [],
    methods: ready ? snapshot.methods : [],
    records: ready
      ? [
          ...new Map(
            [...snapshot.recent, ...older].map((r) => [r.id, r]),
          ).values(),
        ]
      : [],
    open: ready ? snapshot.open : [],
    loading,
    errors,
    cached,
    historyError: ready ? snapshot.states.recent?.error : "",
    openError: ready ? snapshot.states.open?.error : "",
    more,
    paging,
    pageError,
    loadMore,
    now,
  };
}
