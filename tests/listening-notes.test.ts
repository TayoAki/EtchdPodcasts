import assert from "node:assert/strict";
import { test } from "node:test";
import { captureMoment, changeNote, notePrefix, notesMarkdown, readNotes } from "../src/lib/podcasts/listening-notes";

function notebookStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
  };
}
const episode = { id: "pilot", title: "The first [episode]", audio: "https://media.example/pilot.mp3", url: "", summary: "", published: "" };

test("moments capture the preceding 30 seconds within the active clip and handle the start of an episode", () => {
  assert.deepEqual(captureMoment(episode, 42.5).clip, { start: 12.5, end: 42.5 });
  assert.deepEqual(captureMoment(episode, 7.5, { start: 5, end: 9 }).clip, { start: 5, end: 7.5 });
  assert.deepEqual(captureMoment(episode, 9.2, { start: 5, end: 9 }).clip, { start: 5, end: 9 });
  assert.deepEqual(captureMoment(episode, 0).clip, { start: 0 });
  for (const time of [2, 5]) assert.deepEqual(captureMoment(episode, time, { start: 5, end: 9 }).clip, { start: 5, end: 9 });
  assert.throws(() => captureMoment(episode, NaN));
});

test("device notes survive reload, stay scoped to a show and export portable replay links without note text in the URL", () => {
  const storage = notebookStorage();
  const note = captureMoment(episode, 42.5);
  const key = notePrefix("sample") + note.id;
  storage.setItem(key, JSON.stringify(note));
  storage.setItem(notePrefix("sample") + "broken", "{");
  assert.equal(readNotes(storage, "other").length, 0);
  const [first] = readNotes(storage, "sample");
  assert.equal(first.id, note.id);
  changeNote(storage, "sample", first, "Remember the example");
  assert.throws(() => changeNote(storage, "sample", first, "stale edit"), /changed in another tab/);
  const notes = readNotes(storage, "sample");
  const md = notesMarkdown("Sample", "sample", notes, "https://listen.example");
  const url = new URL(md.match(/\(<(https:[^>]+)>\)/)![1]);
  assert.equal(url.pathname, "/@sample");
  assert.equal(url.searchParams.get("episode"), "pilot");
  assert.equal(url.searchParams.get("from"), "12.5");
  assert.equal(url.searchParams.get("to"), "42.5");
  assert.doesNotMatch(url.href, /Remember/);
  assert.match(md, /> Remember the example/);
  changeNote(storage, "sample", notes[0], null);
  assert.equal(readNotes(storage, "sample").length, 0);
});
