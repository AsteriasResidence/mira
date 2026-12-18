// Riconosce le persone dentro il telefono. Riceve un fotogramma piccolo, risponde
// solo con rettangoli e un colore medio, poi il fotogramma viene buttato.
const realFetch = self.fetch.bind(self);
self.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url || String(input), self.location.href);
  if (url.origin !== self.location.origin) return Promise.reject(new Error('Connessione esterna bloccata'));
  return realFetch(input, init);
};
for (const k of ['WebSocket', 'XMLHttpRequest', 'EventSource', 'WebTransport', 'BroadcastChannel', 'indexedDB', 'caches']) {
  try { Object.defineProperty(self, k, { value: undefined, configurable: true }); } catch {}
}

self.exports = {};
self.module = { exports: self.exports };
importScripts('../vendor/vision/vision_bundle.js');
const { FilesetResolver, ObjectDetector } = self.exports;

let detector = null;

(async () => {
  try {
    const base = new URL('../vendor/vision', self.location.href).href;
    const files = await FilesetResolver.forVisionTasks(base);
    detector = await ObjectDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: base + '/persone.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE', scoreThreshold: 0.38, maxResults: 6, categoryAllowlist: ['person'],
    });
    detector.detect(new ImageData(320, 320));
    self.postMessage({ ready: true });
  } catch (e) {
    self.postMessage({ error: String(e && e.message || e) });
  }
})();

self.onmessage = ({ data }) => {
  if (!detector) return;
  let boxes = [];
  try {
    const img = new ImageData(new Uint8ClampedArray(data.buf), 320, 320);
    boxes = detector.detect(img).detections.map(d => {
      const b = d.boundingBox;
      return {
        x: b.originX / 320, y: b.originY / 320, w: b.width / 320, h: b.height / 320,
        s: d.categories[0].score, rgb: shirt(img, b),
      };
    });
  } catch (e) { self.postMessage({ warn: String(e) }); }
  new Uint8ClampedArray(data.buf).fill(0);
  self.postMessage({ id: data.id, boxes });
};

// Colore medio della zona maglia: serve solo a capire quale amico è.
function shirt(img, b) {
  const tall = b.height > b.width * 1.5;
  const x0 = Math.max(0, b.originX + b.width * 0.32), x1 = Math.min(320, b.originX + b.width * 0.68);
  const y0 = Math.max(0, b.originY + b.height * (tall ? 0.24 : 0.5)), y1 = Math.min(320, b.originY + b.height * (tall ? 0.46 : 0.85));
  const px = [];
  for (let gy = 0; gy < 12; gy++) for (let gx = 0; gx < 12; gx++) {
    const i = ((y0 + (y1 - y0) * (gy + .5) / 12 | 0) * 320 + (x0 + (x1 - x0) * (gx + .5) / 12 | 0)) * 4;
    px.push([img.data[i], img.data[i + 1], img.data[i + 2]]);
  }
  return [0, 1, 2].map(c => px.map(p => p[c]).sort((a, z) => a - z)[72]); // mediana
}
