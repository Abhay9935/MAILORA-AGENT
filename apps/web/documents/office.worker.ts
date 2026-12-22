import { office } from "./office";
self.onmessage = ({ data }) => {
  try {
    self.postMessage(office(new Uint8Array(data.buffer), data.word));
  } catch {
    self.postMessage(null);
  }
};
