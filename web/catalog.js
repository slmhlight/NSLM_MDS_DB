// catalog_store: the machine and powder catalogs. Each is the newest
// <kind>_<date>.enc this browser holds a key for -- a ZIP of <kind>.json
// and, for machines, images.json. A catalog is fetched the first time its
// window opens and kept for the session. The product pictures are files of
// their own (data/archive/img/<id>.bin), each under a key of its own that
// images.json carries, and one is fetched when it is first shown.
import { decryptPayload, decryptWithKey } from "./crypto.js";
import { parsePyJson } from "./py.js";
import { readZip, extract } from "./zip.js";

const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

// The highest layout number ("_format", absent = 1) this page reads for
// each kind of document; _pack_data_enc.py's DATA_FORMAT stamps it.
const DATA_FORMAT = { material_db: 1, machines: 2, powders: 1 };

// A document packed for a newer page than this one.
export class NewerData extends Error {}

export function checkFormat(kind, doc, file) {
  if (!((doc?._format ?? 1) <= DATA_FORMAT[kind]))
    throw new NewerData(`This page is older than the data it found (${file}). Reload the page to update the viewer.`);
}

// fetchBytes(path, v, onProgress) as in app.js; manifest() and keystore()
// return the current ones.
export function createCatalogs({ fetchBytes, manifest, keystore }) {
  let cache = new Map();

  async function open(kind, onProgress) {
    const rows = manifest().payloads.filter((p) => p.kind === kind);       // newest first
    if (!rows.length) throw new Error(`no ${kind}_*.enc in data/archive`);
    const ks = keystore();
    if (!Object.keys(ks).length) throw new Error("no keystore — cannot open the catalog");
    for (const p of rows) {
      const pw = ks[p.key_id];
      if (pw === undefined) continue;
      // A download that fails is not a key problem: it ends the attempt.
      const bytes = await fetchBytes(`data/archive/${p.file}`, p.v,
                                     onProgress && ((got) => onProgress(got, p.size)));
      let plain;
      try {
        plain = await decryptPayload(bytes, pw);
      } catch (e) {
        console.warn(`catalog: decrypt failed for ${p.file}:`, e);
        continue;
      }
      try {
        const zip = readZip(plain);
        const read = async (name) => new TextDecoder().decode(await extract(plain, zip.get(name)));
        if (!zip.has(`${kind}.json`)) throw new Error(`no ${kind}.json inside`);
        const doc = parsePyJson(await read(`${kind}.json`));
        checkFormat(kind, doc, p.file);
        const index = zip.has("images.json") ? JSON.parse(await read("images.json")) : {};
        return { doc, info: `${p.file} (key_id=${p.key_id})`, images: imageStore(index, fetchBytes) };
      } catch (e) {
        if (e instanceof NewerData) throw e;       // an older payload is not the answer
        console.warn(`catalog: ${p.file} is not a valid payload:`, e);
      }
    }
    const have = [...new Set(rows.map((p) => p.file))].sort();
    throw new Error(`no decryptable ${kind} payload among [${have.map((f) => `'${f}'`).join(", ")}]`);
  }

  return {
    // -> Promise<{doc, info, images}>; rejects with the reason it cannot open.
    load(kind, onProgress) {
      if (!cache.has(kind)) {
        const p = open(kind, onProgress);
        p.catch(() => cache.delete(kind));
        cache.set(kind, p);
      }
      return cache.get(kind);
    },
    // A new key may open a newer catalog: start over.
    reset() {
      for (const p of cache.values()) p.then((c) => c.images.revoke(), () => {});
      cache = new Map();
    },
  };
}

// index: images.json, {image_path: {id, key}}.
function imageStore(index, fetchBytes) {
  const urls = new Map();
  return {
    // catalog_store.image_bytes: "machine_images/x.jpg" and the older
    // "data/machine_images/x.jpg" both resolve. -> Promise<object URL | null>
    url(relPath) {
      if (!relPath || typeof relPath !== "string") return Promise.resolve(null);
      const rel = relPath.replace(/\\/g, "/").replace(/^[./]+/, "");
      const name = [rel, rel.startsWith("data/") ? rel.slice(5) : `data/${rel}`].find((n) => Object.hasOwn(index, n));
      if (!name) return Promise.resolve(null);
      if (!urls.has(name)) {
        const type = MIME[name.split(".").pop().toLowerCase()] || "application/octet-stream";
        urls.set(name, fetchBytes(`data/archive/img/${index[name].id}.bin`)
          .then((b) => decryptWithKey(b, index[name].key))
          .then((b) => URL.createObjectURL(new Blob([b], { type })))
          .catch((e) => {
            console.warn(`catalog: picture ${name} did not open:`, e);
            urls.delete(name);                     // the next view tries again
            return null;
          }));
      }
      return urls.get(name);
    },
    revoke() {
      for (const p of urls.values()) p.then((u) => { if (u) URL.revokeObjectURL(u); });
      urls.clear();
    },
  };
}
