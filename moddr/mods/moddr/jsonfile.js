// moddr.json's writes, with the expected-text guard. No herdr import, so the tests can run it.
// store.js calls these with io { read(): text or null, write(text, expected) }, where write
// fails when the file no longer holds `expected` (Herdr's writeTextFile).
//
// Every copy keeps its own base: the text its current data was read from or written as
// (Ctx.known, kept paired by persistIn). A save that finds other text on disk merges it in.
// Moddr's own pending change (`self` on its entry) is written only by claim, and its `installed`
// by claim or by this copy's own change to it, so a save never puts back a value another copy
// wrote after this copy's read.

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const SELF = "moddr";
const TRIES = 3;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The file's text as data, { mods: {} } when there is none, or null when it is not an object. */
export function parse(text) {
  if (text === null || text === undefined) return { mods: {} };
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!isObj(data)) return null;
  if (!isObj(data.mods)) data.mods = {};
  return data;
}

const serialize = (data) => JSON.stringify(data, null, 2) + "\n";

/** Sets a field of Moddr's entry to the value `from` holds, deleting it when `from` has none. */
function take(entry, from, field) {
  if (from?.[field] === undefined) delete entry[field];
  else entry[field] = from[field];
}

/** Brings into `data` what another writer changed since `base`: when the disk moved, the mods
 *  this copy did not change (`changed`); on Moddr's entry, `self` always, and `installed` when
 *  the disk's differs from the base's. */
function merge(data, changed, disk, base, moved) {
  if (moved) {
    for (const [name, entry] of Object.entries(disk.mods)) if (!changed.has(name)) data.mods[name] = entry;
    for (const name of Object.keys(data.mods)) if (!(name in disk.mods) && !changed.has(name)) delete data.mods[name];
  }
  const e = data.mods[SELF];
  if (!isObj(e)) return;
  const now = disk.mods[SELF];
  take(e, now, "self");
  if (moved && !same(now?.installed, base?.mods?.[SELF]?.installed)) take(e, now, "installed");
}

/** Writes `data` over the file, merging in another writer's change since `base` (the text this
 *  copy last read or wrote, null for none). changed: the mods this copy changed. The write
 *  expects the text just read, so a write between the two is read in on the next try. Returns
 *  the text written. */
export async function saveTo(io, data, changed, base) {
  const was = base ?? null;
  const baseData = parse(was);
  for (let i = 0; i < TRIES; i++) {
    const text = await io.read();
    const moved = text !== was;
    const disk = parse(text);
    if (!disk) {
      // Not JSON: written over only when this copy read it so (load reported it).
      if (moved) throw new Error("moddr.json changed and is not valid JSON");
    } else merge(data, changed, disk, baseData, moved);
    const next = serialize(data);
    try {
      await io.write(next, text);
    } catch { continue; }
    return next;
  }
  throw new Error("moddr.json kept changing while Moddr wrote it. Try again");
}

/** saveTo for a copy { data, known }: saves copy.data on the base copy.known, and sets known to
 *  the text written only when copy.data is still the object it saved. A load or claim that
 *  replaced copy.data meanwhile set known to the text that data came from, and that stays, so
 *  known always names the text the copy's current data was read from or written as. */
export async function persistIn(io, copy, changed) {
  const data = copy.data;
  const text = await saveTo(io, data, changed, copy.known);
  if (copy.data === data) copy.known = text;
  return text;
}

/**
 * Changes the file as it is on disk now, and writes it only if nobody wrote it meanwhile.
 * change(data) changes data in place and returns false to write nothing. A write that loses to
 * another writer reads the file again and asks change again. Returns { data, text } as written,
 * or null when change wrote nothing or the file cannot be read.
 */
export async function claimIn(io, change) {
  for (let i = 0; i < TRIES; i++) {
    const text = await io.read();
    const data = parse(text);
    if (!data) return null;
    if (!change(data)) return null;
    const next = serialize(data);
    try {
      await io.write(next, text);
    } catch { continue; }
    return { data, text: next };
  }
  throw new Error("moddr.json kept changing while Moddr wrote it. Try again");
}
