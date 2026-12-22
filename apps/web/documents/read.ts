export function officeText(buffer: ArrayBuffer, word: boolean) {
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(new URL("./office.worker.ts", import.meta.url), {
      type: "module",
    });
    const timer = setTimeout(() => done(), 8000);
    function done(value?: string) {
      clearTimeout(timer);
      worker.terminate();
      if (value) resolve(value);
      else reject(Error());
    }
    worker.onerror = () => done();
    worker.onmessage = (e) => done(e.data);
    worker.postMessage({ buffer, word }, [buffer]);
  });
}
