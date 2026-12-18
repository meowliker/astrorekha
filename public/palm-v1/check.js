// Classic worker: MediaPipe uses importScripts for its WASM loader.
self.exports = {};
importScripts("./runtime/vision.js");
const {FilesetResolver, HandLandmarker} = self.exports;
async function openDetector() {
  const [vision, model] = await Promise.all([
    FilesetResolver.forVisionTasks(new URL("./runtime", self.location).href),
    // Pass the stream to MediaPipe so WASM loads while the model downloads.
    fetch("./hand.task", {priority: "low"}).then(async response => {
      if (!response.ok) throw new Error("Model unavailable");
      return response.body?.getReader() || new Uint8Array(await response.arrayBuffer());
    }),
  ]);
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: {modelAssetBuffer: model, delegate: "CPU"},
    runningMode: "IMAGE", numHands: 1,
    minHandDetectionConfidence: 0.3, minHandPresenceConfidence: 0.3, minTrackingConfidence: 0.3,
  });
}
openDetector().then(detector => {
  self.onmessage = ({data}) => {
    try {
      const points = detector.detect(data).landmarks[0] || [];
      self.postMessage({points});
    } catch {
      self.postMessage({error: true});
    }
  };
  self.postMessage({ready: true});
}).catch(() => self.postMessage({error: true}));
