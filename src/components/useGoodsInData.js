import { useEffect, useRef, useState, useCallback } from "react";
import {
  collection,
  query,
  where,
  onSnapshot,
  getDocs,
  orderBy,
  limit,
  startAfter,
} from "firebase/firestore";
import { db } from "../firebase";
import { goodsError } from "./goodsInModel.js";

const PAGE_SIZE = 30;
const mapRows = (snapshot) =>
  snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));
export default function useGoodsInData(site, date) {
  const [state, setState] = useState({
    site: null,
    data: {},
    ready: {},
    errors: {},
  });
  const [day, setDay] = useState({
    site: null,
    date: null,
    rows: [],
    error: "",
    ready: false,
  });
  const [history, setHistory] = useState({
    site: null,
    rows: [],
    more: false,
    loading: false,
    error: "",
    loaded: false,
  });
  const cursor = useRef(null),
    inFlight = useRef(false),
    generation = useRef(0);
  useEffect(() => {
    generation.current += 1;
    cursor.current = null;
    inFlight.current = false;
    setHistory({
      site,
      rows: [],
      more: false,
      loading: false,
      error: "",
      loaded: false,
    });
    if (!site) return;
    let active = true;
    setState({ site, data: {}, ready: {}, errors: {} });
    const unsubs = ["stockItems", "suppliers", "equipment", "adminOptions"].map(
      (name) =>
        onSnapshot(
          query(collection(db, name), where("site", "==", site)),
          (snapshot) => {
            if (active)
              setState((old) => ({
                ...old,
                data: { ...old.data, [name]: mapRows(snapshot) },
                ready: { ...old.ready, [name]: true },
                errors: { ...old.errors, [name]: "" },
              }));
          },
          (error) => {
            if (active)
              setState((old) => ({
                ...old,
                ready: { ...old.ready, [name]: false },
                errors: { ...old.errors, [name]: goodsError(error) },
              }));
          },
        ),
    );
    return () => {
      active = false;
      generation.current += 1;
      unsubs.forEach((unsub) => unsub());
    };
  }, [site]);
  useEffect(() => {
    if (!site || !date) return;
    let active = true;
    setDay({ site, date, rows: [], error: "", ready: false });
    const unsub = onSnapshot(
      query(
        collection(db, "goodsIn"),
        where("site", "==", site),
        where("deliveryDate", "==", date),
      ),
      (snapshot) => {
        if (active)
          setDay({
            site,
            date,
            rows: mapRows(snapshot),
            error: "",
            ready: true,
          });
      },
      (error) => {
        if (active)
          setDay({
            site,
            date,
            rows: [],
            error: goodsError(error),
            ready: false,
          });
      },
    );
    return () => {
      active = false;
      unsub();
    };
  }, [site, date]);
  const loadHistory = useCallback(
    async (reset = false) => {
      if (!site || inFlight.current) return;
      inFlight.current = true;
      const currentGeneration = generation.current;
      setHistory((old) => ({ ...old, loading: true, error: "" }));
      try {
        const snap = await getDocs(
          query(
            collection(db, "goodsIn"),
            where("site", "==", site),
            orderBy("deliveryDate", "desc"),
            ...(!reset && cursor.current ? [startAfter(cursor.current)] : []),
            limit(PAGE_SIZE),
          ),
        );
        if (currentGeneration !== generation.current) return;
        cursor.current = snap.docs.at(-1) || null;
        setHistory((old) => ({
          site,
          rows: [
            ...new Map(
              [...(reset ? [] : old.rows), ...mapRows(snap)].map((row) => [
                row.id,
                row,
              ]),
            ).values(),
          ],
          loading: false,
          error: "",
          more: snap.size === PAGE_SIZE,
          loaded: true,
        }));
      } catch (error) {
        if (currentGeneration === generation.current)
          setHistory((old) => ({
            ...old,
            loading: false,
            error: goodsError(error),
          }));
      } finally {
        if (currentGeneration === generation.current) inFlight.current = false;
      }
    },
    [site],
  );
  const current =
    state.site === site ? state : { data: {}, ready: {}, errors: {} };
  return {
    data: current.data,
    ready: current.ready,
    errors: current.errors,
    loading: !current.ready.stockItems || !current.ready.suppliers,
    day:
      day.site === site && day.date === date
        ? day
        : { rows: [], ready: false, error: "" },
    history:
      history.site === site
        ? history
        : { rows: [], more: false, loaded: false },
    loadHistory,
  };
}
