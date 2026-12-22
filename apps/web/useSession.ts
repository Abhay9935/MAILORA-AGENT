import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { client, api } from "./shared";
import { pollDelay } from "./poll";
import { takeQuestion } from "./deviceStorage";

type Session =
  | { authenticated: false }
  | {
      authenticated: true;
      serverTime: number;
      expires: number;
      revision: string;
    };
export function useSession() {
  const quiet = useRef(0),
    active = useRef(Date.now());
  const session = useQuery({
    queryKey: ["/session"],
    queryFn: async () => {
      const before = client.getQueryData<Session>(["/session"]);
      const current = await api<Session>("/session");
      quiet.current =
        before?.authenticated &&
        current.authenticated &&
        current.revision === before.revision
          ? quiet.current + 1
          : 0;
      return current;
    },
    refetchInterval: (q) =>
      q.state.data?.authenticated === false
        ? false
        : pollDelay(quiet.current, Date.now() - active.current),
  });
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    const data = session.data;
    if (!data) return;
    if (!data.authenticated) {
      previous.current = undefined;
      takeQuestion();
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== "/session" });
      return;
    }
    if (previous.current !== undefined && previous.current !== data.revision)
      void client.invalidateQueries(
        {
          predicate: (q) =>
            q.queryKey[0] !== "/session" &&
            q.queryKey[0] !== "linked" &&
            q.queryKey[0] !== "/google/labels",
        },
        { cancelRefetch: false },
      );
    previous.current = data.revision;
    if (!Number.isFinite(data.expires - data.serverTime)) return; // Compatible with earlier Workers.
    const deadline = session.dataUpdatedAt + data.expires - data.serverTime;
    const expire = () => {
      if (Date.now() < deadline || client.getQueryData(["/session"]) !== data)
        return;
      void client.cancelQueries({ queryKey: ["/session"] });
      client.setQueryData(["/session"], { authenticated: false });
    };
    const timer = window.setTimeout(expire, Math.max(0, deadline - Date.now()));
    document.addEventListener("visibilitychange", expire);
    window.addEventListener("pageshow", expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
      window.removeEventListener("pageshow", expire);
    };
  }, [session.data, session.dataUpdatedAt]);
  useEffect(() => {
    function activity() {
      const now = Date.now();
      if (now - active.current >= 300000) {
        quiet.current = 0;
        void client.invalidateQueries(
          { queryKey: ["/session"] },
          { cancelRefetch: false },
        );
      }
      active.current = now;
    }
    function changed(event: StorageEvent) {
      if (
        event.key === "mailos.changed" &&
        document.visibilityState === "visible" &&
        client.getQueryData<Session>(["/session"])?.authenticated
      )
        void client.invalidateQueries({}, { cancelRefetch: false });
    }
    window.addEventListener("storage", changed);
    window.addEventListener("keydown", activity);
    window.addEventListener("pointerdown", activity);
    window.addEventListener("scroll", activity, { passive: true });
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("scroll", activity);
    };
  }, []);
  return session;
}
