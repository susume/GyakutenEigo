import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { addSkyFestival } from "./skyFestival.js";

test("the festival shares a small draw budget and the whale swims above the roof", () => {
  const scene = new THREE.Scene();
  const animate = addSkyFestival(scene, false);
  let draws = 0, triangles = 0;
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    draws++;
    triangles += object.geometry.index.count / 3;
  });
  assert.ok(draws <= 6, String(draws));
  assert.ok(triangles < 60000, String(triangles));
  const whale = scene.getObjectByName("Festival · Cloud king")!;
  const tail = whale.getObjectByName("Tail flukes")!;
  animate(0);
  const start = whale.position.clone();
  const original = tail.rotation.x;
  animate(1);
  assert.notEqual(tail.rotation.x, original);
  assert.ok(start.distanceTo(whale.position) > 1);
  for (let t=0; t<100; t+=.5) {
    animate(t);
    assert.ok(new THREE.Box3().setFromObject(whale).min.y > 24);
  }
});
