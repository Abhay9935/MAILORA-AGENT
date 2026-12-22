import { useState, useEffect } from "react";
export default function Chime({ active }: { active: boolean }) {
  const [audio, set] = useState<AudioContext>();
  const [failed, fail] = useState(false);
  function play(ctx: AudioContext) {
    const osc = ctx.createOscillator(),
      gain = ctx.createGain(),
      t = ctx.currentTime;
    osc.frequency.value = 740;
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(t + 0.33);
  }
  useEffect(() => {
    if (!audio) return;
    function receive(e: MessageEvent) {
      if (
        e.data === "mailora-refresh" &&
        document.hasFocus() &&
        audio?.state === "running"
      )
        play(audio);
    }
    if (active) navigator.serviceWorker?.addEventListener("message", receive);
    else set(undefined);
    return () => {
      navigator.serviceWorker?.removeEventListener("message", receive);
      void audio.close().catch(() => {});
    };
  }, [active, audio]);
  if (!active || typeof AudioContext === "undefined") return null;
  return (
    <>
      <button
        className="btn"
        aria-pressed={!!audio}
        onClick={() => {
          fail(false);
          if (audio) {
            set(undefined);
            return;
          }
          try {
            const ctx = new AudioContext();
            set(ctx);
            play(ctx);
            void ctx.resume().catch(() => {
              fail(true);
              set(undefined);
            });
          } catch {
            fail(true);
          }
        }}
      >
        {audio ? "Mute alert sound" : "Test and enable alert sound"}
      </button>
      <small>
        Plays for browser mail alerts while this tab has focus. Resets on reload
        or pause.
      </small>
      {failed && (
        <p role="alert">
          Sound unavailable. Check your browser audio settings.
        </p>
      )}
    </>
  );
}
