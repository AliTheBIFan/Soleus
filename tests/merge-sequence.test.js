const { test } = require("node:test");
const assert = require("node:assert/strict");
const sequence = require("../src/renderer/scripts/merge-sequence");
const item = (id, duration = 1) => ({ id, file: { path: id + ".mp4", duration } });
test("drop boundaries and repeating the same source do not corrupt order", () => {
  const clips = [item("A"), item("B"), item("C")];
  assert.equal(sequence.move(clips, "A", sequence.dropDestination(clips, "A", 3)), true);
  assert.deepEqual(clips.map(c => c.id), ["B","C","A"]);
  assert.equal(sequence.move(clips, "A", sequence.dropDestination(clips, "A", 0)), true);
  assert.deepEqual(clips.map(c => c.id), ["A","B","C"]);
  assert.equal(sequence.move(clips,"B",sequence.dropDestination(clips,"B",2)),false);
  const duplicate = sequence.duplicate(clips, "B", "B2", 200);
  assert.equal(duplicate.file.path, "B.mp4");
  assert.deepEqual(clips.map(c => c.id), ["A","B","B2","C"]);
  assert.equal(sequence.duplicate(clips,"B","B2",200),null);
  assert.equal(sequence.duplicate(clips,"C","C2",4),null);
  assert.equal(sequence.move(clips,"unknown",0),false);
  clips.splice(clips.findIndex(c=>c.id==="B"),1);
  assert.deepEqual(clips.map(c=>c.file.path),["A.mp4","B.mp4","C.mp4"]);
});
test("sequence seeking uses clip boundaries, including repeated files", () => {
  const clips = [item("A",2),item("B",3)];
  sequence.duplicate(clips,"A","A2",200);
  assert.deepEqual(sequence.position(clips,2),{clip:clips[1],time:0});
  assert.deepEqual(sequence.position(clips,4.5),{clip:clips[2],time:.5});
  assert.deepEqual(sequence.position(clips,100),{clip:clips[2],time:3});
  assert.equal(sequence.position([],0),null);
});
