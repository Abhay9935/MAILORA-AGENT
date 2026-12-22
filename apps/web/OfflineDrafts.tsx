import { OfflineReader } from "./OfflineReader";
import { clientProtocol } from "../protocol";
import { useEffect, useState, useRef } from "react";
import { api, client } from "./shared";
import {
  unlockVault,
  storageKey,
  enqueue,
  keepBoth,
  type Draft,
  type Vault,
} from "./OfflineVault";
import "./OfflineDrafts.css";
type Unlocked = Awaited<ReturnType<typeof unlockVault>>;
const blank = { id: "", revision: "", subject: "", body: "", to: "" };
const lockEvent = "mailos-lock-drafts";

function hasVault() {
  try {
    return !!localStorage.getItem(storageKey);
  } catch {
    return false;
  }
}

export function clearLocalDrafts(erase = false) {
  window.dispatchEvent(new Event(lockEvent));
  try {
    if (erase) localStorage.removeItem(storageKey);
    localStorage.setItem(lockEvent, String(Date.now()));
  } catch {
    if (erase)
      window.alert(
        "Storage unavailable. Clear site data on this device to remove any encrypted offline drafts.",
      );
  }
}

export function OfflineDrafts({ authenticated }: { authenticated: boolean }) {
  const [vault, setVault] = useState<Unlocked | null>(null);
  const [enabled, setEnabled] = useState(() => hasVault());
  const [draft, edit] = useState<Draft>(blank);
  const [dirty, mark] = useState(false);
  const [shared, share] = useState("");
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [error, fail] = useState("");
  const [syncError, stop] = useState("");
  const [stale, setStale] = useState(false);
  const [conflict, setConflict] = useState<Draft | null>(null);
  const [password, setPassword] = useState("");
  const generation = useRef(0);
  const pending = vault?.state.pending.length ?? 0;
  useEffect(() => {
    function lock() {
      generation.current++;
      setVault(null);
      setConflict(null);
      setStale(false);
      setPassword("");
      edit(blank);
      mark(false);
      share("");
      fail("");
      stop("");
      setBusy(false);
      setEnabled(hasVault());
    }
    function connectivity() {
      setOnline(navigator.onLine);
      stop("");
    }
    function incoming() {
      if (!location.hash.startsWith("#share=")) return;
      const encoded = location.hash.slice(7);
      history.replaceState(null, "", "#Device");
      try {
        const body = decodeURIComponent(encoded);
        if (body.length > 10000) throw Error();
        share(body);
      } catch {
        fail(
          "Cannot import this share. Use plain text up to 10,000 characters.",
        );
      }
    }
    function storage(e: StorageEvent) {
      if (e.key === lockEvent || e.key === "mailos.signed-out") lock();
      if (e.key === storageKey || e.key === null) {
        setEnabled(hasVault());
        if (!e.newValue) lock();
        else setStale(true);
      }
    }
    incoming();
    window.addEventListener("hashchange", incoming);
    window.addEventListener("storage", storage);
    window.addEventListener(lockEvent, lock);
    window.addEventListener("online", connectivity);
    window.addEventListener("offline", connectivity);
    return () => {
      window.removeEventListener("hashchange", incoming);
      window.removeEventListener("storage", storage);
      window.removeEventListener(lockEvent, lock);
      window.removeEventListener("online", connectivity);
      window.removeEventListener("offline", connectivity);
    };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (authenticated) stop("");
  }, [authenticated]);
  // Only one operation at a time touches the encrypted snapshot.
  useEffect(() => {
    if (
      !vault ||
      !authenticated ||
      !online ||
      busy ||
      !pending ||
      syncError ||
      stale ||
      conflict
    )
      return;
    const { state, persist } = vault;
    const snapshot = vault;
    const [head, ...tail] = state.pending;
    const token = generation.current;
    setBusy(true);
    async function send() {
      try {
        if (snapshot.stale()) {
          setStale(true);
          return;
        }
        const response = await fetch("/api/offline/drafts", {
          method: "POST",
          headers: {
            "X-MailOS-Protocol": clientProtocol,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ...head, workspace: state.workspace }),
          signal: AbortSignal.timeout(15000),
        });
        if (token !== generation.current) return;
        if (response.status === 401) {
          client.setQueryData(["/session"], { authenticated: false });
          throw Error("Sign in to sync drafts.");
        }
        if (response.status === 409) {
          const issue = (await response.json()) as {
            current?: Draft;
            error: string;
          };
          if (token !== generation.current) return;
          if (issue.current?.id === head.draft.id) {
            setConflict(issue.current);
            return;
          }
          throw Error(issue.error);
        }
        if (
          !response.ok ||
          ((await response.json()) as { revision?: string }).revision !==
            head.draft.revision
        )
          throw Error();
        if (token !== generation.current) return;
        const next = { ...state, pending: tail, synced: Date.now() };
        await persist(next);
        if (token === generation.current)
          setVault({ ...snapshot, state: next });
      } catch (e) {
        if (token === generation.current)
          stop(
            e instanceof Error && e.message
              ? e.message
              : "Sync failed. Your changes remain on this device.",
          );
      } finally {
        if (token === generation.current) setBusy(false);
      }
    }
    void send();
  }, [vault, authenticated, online, busy, pending, syncError, stale, conflict]);

  async function unlock() {
    const token = generation.current;
    setBusy(true);
    fail("");
    try {
      const raw = localStorage.getItem(storageKey);
      if (enabled !== !!raw) throw Error();
      const workspace = enabled
        ? undefined
        : (await api("/offline/enable", {})).workspace;
      const unlocked = await unlockVault(
        password,
        raw,
        workspace,
        () => token === generation.current,
      );
      if (unlocked.stale()) throw Error();
      if (token === generation.current) {
        if (vault) {
          edit(dirty ? { ...draft, id: "", revision: "" } : blank);
        }
        setStale(false);
        setConflict(null);
        stop("");
        setVault(unlocked);
        setEnabled(true);
      }
    } catch {
      fail(
        enabled
          ? "Cannot unlock drafts. Check your passphrase."
          : "Could not enable drafts. Check your connection and storage permissions.",
      );
    } finally {
      if (token === generation.current) setBusy(false);
      setPassword("");
    }
  }
  async function restore() {
    if (!vault) return;
    const token = generation.current;
    setBusy(true);
    fail("");
    try {
      const remote = await api<Draft[]>("/offline/restore", {
        workspace: vault.state.workspace,
      });
      const { state, persist } = vault;
      const extra = remote.filter(
        (item) => !state.drafts.some((local) => item.id === local.id),
      );
      if (token !== generation.current) return;
      const next = {
        ...state,
        synced: Date.now(),
        drafts: [...state.drafts, ...extra],
      };
      await persist(next);
      if (token === generation.current) setVault({ ...vault, state: next });
    } catch {
      if (token === generation.current)
        fail(
          "Cannot restore drafts. Check your session, workspace and device storage.",
        );
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }
  async function save(next: Vault, readingOnly = false) {
    if (!vault) return;
    const token = generation.current;
    setBusy(true);
    fail("");
    try {
      await vault.persist(next);
      if (token === generation.current) {
        setVault({ ...vault, state: next });
        setConflict(null);
        if (readingOnly) return;
        edit(next.drafts[0]);
        mark(false);
        stop("");
      }
    } catch {
      fail(
        "Changes not saved. Check free space or changes in another tab. Copy this text before closing.",
      );
    } finally {
      if (token === generation.current) setBusy(false);
    }
  }
  function select(item: Draft) {
    if (dirty && !confirm("Discard the unsaved edits in this editor?"))
      return false;
    edit(item);
    mark(false);
    fail("");
    return true;
  }
  const label = enabled ? "Unlock drafts" : "Enable offline drafts";
  return (
    <section className="card offline-drafts">
      <h2>Offline drafts</h2>
      <p>
        Save text on this device and sync encrypted copies to MailOS when signed
        in and connected. Drafts stay unsent and never go to Gmail.
      </p>
      {shared && (
        <p>
          A share is waiting for review. Import only content you trust.{" "}
          <button className="btn" onClick={() => share("")}>
            Dismiss share
          </button>
        </p>
      )}
      {vault && stale && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void unlock();
          }}
        >
          <p role="alert">
            Another tab changed drafts. Refresh before saving. Unsaved edits
            will become a new draft.
          </p>
          <label>
            Draft passphrase
            <input
              required
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="btn" disabled={busy}>
            Refresh device drafts
          </button>
        </form>
      )}
      {!vault ? (
        !enabled && (!authenticated || !online) ? (
          <p>Sign in online once to enable offline drafts on this device.</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void unlock();
            }}
          >
            {!enabled && (
              <p>
                Use a separate passphrase on a trusted device. Local copies
                remain encrypted after sign-out. Losing your passphrase or
                clearing site data loses unsynced changes.
              </p>
            )}
            <label>
              Draft passphrase
              <input
                type="password"
                autoComplete="off"
                placeholder="At least 12 characters"
                minLength={12}
                maxLength={256}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button className="btn" disabled={busy}>
              {label}
            </button>
          </form>
        )
      ) : (
        <>
          <p role="status">
            {online && authenticated ? "Connected" : "Local only"} · {pending}{" "}
            pending · Last draft sync{" "}
            {vault.state.synced
              ? new Date(vault.state.synced).toLocaleString()
              : "never"}
          </p>
          <OfflineReader
            copies={vault.state.reading ?? []}
            disabled={busy || stale || !!conflict}
            connected={authenticated && online}
            save={(reading) => void save({ ...vault.state, reading }, true)}
          />
          {conflict && !stale && (
            <div>
              <p role="alert">
                Another device edited this draft. Keep both to save the latest
                local version as a new draft and keep the synced version
                unchanged.
              </p>
              <button
                className="btn"
                disabled={busy || dirty}
                onClick={() => void save(keepBoth(vault.state, conflict))}
              >
                Keep both drafts
              </button>
              {dirty && <p>Save your edits first.</p>}
            </div>
          )}
          {syncError && (
            <p role="alert">
              {syncError}{" "}
              <button
                className="btn"
                disabled={!online || !authenticated || busy}
                onClick={() => stop("")}
              >
                Retry sync
              </button>
            </p>
          )}
          {authenticated && online && (
            <button
              className="btn"
              disabled={busy || !!pending || stale}
              onClick={() => void restore()}
            >
              Restore missing drafts from last 20 synced
            </button>
          )}
          <div className="draft-choices">
            <button
              className="btn"
              disabled={busy}
              onClick={() => select(blank)}
            >
              New draft
            </button>
            {vault.state.drafts.map((item) => (
              <button
                className="btn"
                disabled={busy}
                key={item.id}
                aria-pressed={item.id === draft.id}
                onClick={() => select(item)}
              >
                {item.subject ||
                  item.to ||
                  item.body.slice(0, 40) ||
                  "Untitled"}
              </button>
            ))}
          </div>
          {shared && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (select({ ...blank, body: shared })) {
                  mark(true);
                  share("");
                }
              }}
            >
              Import shared text
            </button>
          )}
          <form
            data-unsaved-draft={dirty}
            onSubmit={(e) => {
              e.preventDefault();
              const next = {
                ...draft,
                id: draft.id || crypto.randomUUID(),
                revision: crypto.randomUUID(),
              };
              void save(enqueue(vault.state, next));
            }}
          >
            <fieldset disabled={busy}>
              <label>
                Draft recipient
                <input
                  maxLength={512}
                  value={draft.to}
                  onChange={(e) => {
                    edit({ ...draft, to: e.target.value });
                    mark(true);
                  }}
                />
              </label>
              <label>
                Draft subject
                <input
                  maxLength={512}
                  value={draft.subject}
                  onChange={(e) => {
                    edit({ ...draft, subject: e.target.value });
                    mark(true);
                  }}
                />
              </label>
              <label>
                Draft message
                <textarea
                  rows={6}
                  maxLength={10000}
                  value={draft.body}
                  onChange={(e) => {
                    edit({ ...draft, body: e.target.value });
                    mark(true);
                  }}
                />
              </label>
            </fieldset>
            <button
              className="btn primary"
              disabled={
                !dirty ||
                busy ||
                stale ||
                !(draft.body || draft.subject || draft.to)
              }
            >
              Save draft
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                if (select(blank)) window.dispatchEvent(new Event(lockEvent));
              }}
            >
              Lock drafts
            </button>
          </form>
        </>
      )}
      {enabled && !stale && (
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            if (
              confirm(
                "Permanently delete all offline reading copies and drafts from this device, including pending edits? Synced copies remain in MailOS.",
              )
            ) {
              clearLocalDrafts(true);
              setEnabled(false);
            }
          }}
        >
          Remove device drafts
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
