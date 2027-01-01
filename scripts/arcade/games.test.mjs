import test from "node:test";
import assert from "node:assert/strict";
import { games } from "../../apps/web/public/arcade/games.js";

test("keep resets after defeat without losing the record", () => {
  const [keep] = games,
    game = keep.start();
  keep.turn(game, 0);
  assert.equal(game.hp, 9);
  for (let i = 0; i < 30 && game.wave !== 1; i++) keep.turn(game, 2);
  assert.equal(game.wave, 1);
  assert.ok(game.best > 1);
});
test("each fishing area has a different pair of species", () => {
  const reef = games[1],
    game = reef.start();
  for (const area of [0, 1, 2]) reef.turn(game, area);
  assert.equal(game.casts, 3);
  for (const offset of [0, 2, 4])
    assert.equal(game.fish[offset] + game.fish[offset + 1], 1);
});
test("a slide merges each tile at most once and a blocked turn is free", () => {
  const orchard = games[2],
    game = orchard.start();
  assert.equal(orchard.turn(game, 1), false);
  game.tiles = [2, 2, 4, 0, 0, 0, 0, 0, 0];
  orchard.turn(game, 0);
  assert.deepEqual(game.tiles.slice(0, 2), [4, 4]);
  assert.equal(
    game.tiles.reduce((n, x) => n + x),
    10,
  );
});
