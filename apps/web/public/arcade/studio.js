// Original canvas artwork. All coordinates are in a 720 × 480 playfield.
export const TAU = Math.PI * 2,
  clamp = (v, a, b) => Math.max(a, Math.min(v, b)),
  pick = (a) => a[Math.floor(Math.random() * a.length)];
export function rect(c, col, x, y, w, h, r = 0) {
  c.fillStyle = col;
  if (!r) return c.fillRect(x, y, w, h);
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}
export function disk(c, col, x, y, r, ry = r) {
  c.fillStyle = col;
  c.beginPath();
  c.ellipse(x, y, r, ry, 0, 0, TAU);
  c.fill();
}
export function line(c, col, w, ...pts) {
  c.strokeStyle = col;
  c.lineWidth = w;
  c.lineJoin = c.lineCap = "round";
  c.beginPath();
  for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.stroke();
}
export function poly(c, col, ...pts) {
  c.fillStyle = col;
  c.beginPath();
  for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath();
  c.fill();
}
export function txt(c, t, x, y, size = 20, color = "#fff", align = "center") {
  c.textAlign = align;
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.font = "900 " + size + "px system-ui,sans-serif";
  c.fillText(t, x, y);
}
export function bg(c, a, b) {
  let g = c.createLinearGradient(0, 0, 0, 480);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  rect(c, g, 0, 0, 720, 480);
}
export function star(c, x, y, s, color = "#fff8a4") {
  poly(
    c,
    color,
    x,
    y - s,
    x + s * 0.26,
    y - s * 0.27,
    x + s,
    y,
    x + s * 0.26,
    y + s * 0.27,
    x,
    y + s,
    x - s * 0.26,
    y + s * 0.27,
    x - s,
    y,
    x - s * 0.26,
    y - s * 0.27,
  );
}
export const colors = [
  "#ff6986",
  "#67eed5",
  "#ffcd58",
  "#ada0ff",
  "#6fc5ff",
  "#f5a570",
];
export function critter(c, x, y, s, i, t = 0) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  const col = colors[i % 6],
    edge = "#242043";
  const ear = i % 3;
  disk(c, "#100d2a40", 0, 18, 22, 6);
  c.scale(1, 1 + Math.sin(t * 6 + i) * 0.045);
  for (let f of [-1, 1]) {
    if (ear === 0) poly(c, col, f * 22, -5, f * 19, -29, f * 3, -12);
    if (ear === 1) {
      disk(c, col, 13 * f, -18, 6, 15);
      disk(c, "#fff9dd", 13 * f, -19, 2, 9);
    }
    if (ear === 2) {
      disk(c, edge, 15 * f, -13, 10);
      disk(c, col, 15 * f, -13, 7);
    }
    disk(c, edge, 11 * f, 16, 8, 5);
  }
  rect(c, edge, -24, -18, 48, 36, 16);
  rect(c, col, -22, -18, 44, 33, 15);
  disk(c, "#fff6dd", 0, 6, 14, 8);
  for (let f of [-1, 1]) {
    disk(c, edge, 9 * f, -2, 3, 5);
    disk(c, "white", 9 * f + 1, -4, 1.3);
    disk(c, "#e44f685f", 16 * f, 4, 4, 2);
  }
  line(c, edge, 1.8, -3, 5, 0, 7, 3, 5);
  c.restore();
}
export function ship(c, x, y, s, col, angle = 0) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(s, s);
  for (const f of [-1, 1]) {
    poly(c, "#101839", 0, -14, 34 * f, 10, 34 * f, 20, 0, 12);
    poly(c, col, 0, -17, 32 * f, 10, 32 * f, 15, 0, 6);
    poly(c, "#f0ffff", 6 * f, -9, 18 * f, 1, 18 * f, 10, 5 * f, 7);
    rect(c, "#162348", f * 17 - 3, -6, 6, 22, 2);
    rect(c, col, f * 17 - 2, -8, 4, 15, 2);
    poly(c, col, 0, 6, 14 * f, 23, 0, 18);
  }
  poly(c, "#f5ffff", 0, -31, 9, 6, 0, 21, -9, 6);
  disk(c, "#19345d", 0, -4, 5, 10);
  disk(c, "#36dcff", 0, -7, 3, 6);
  c.restore();
}
export function food(c, x, y, i, s = 1) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  disk(c, "#49244545", 2, 17, 26, 7);
  if (i === 0) {
    rect(c, "#9f4d2b", -25, -10, 50, 30, 12);
    rect(c, "#ffd25c", -25, -14, 50, 28, 12);
    rect(c, "#f48983", -25, -15, 50, 23, 12);
    for (let n = 0; n < 7; n++)
      rect(
        c,
        n % 2 ? "#fff5c2" : "#6e507b",
        n * 6 - 19,
        (n % 3) * 5 - 10,
        4,
        3,
        1,
      );
    disk(c, "#9f4d2b", 0, -6, 8, 4);
  } else if (i === 1) {
    disk(c, "#fff4e0", 17, 0, 13);
    disk(c, "#d47652", 17, 0, 8);
    rect(c, "#fffaf1", -20, -11, 39, 33, 11);
    disk(c, "#804534", 0, -10, 19, 6);
    disk(c, "#eac29b", 0, -10, 11, 4);
    for (let n of [-8, 5]) line(c, "#fff7db", 3, n, -21, n + 2, -25, n, -31);
  } else if (i === 2) {
    rect(c, "#ffbb52", -25, 4, 50, 15, 7);
    rect(c, "#65b356", -27, 0, 54, 7, 4);
    rect(c, "#783c27", -27, -8, 54, 10, 4);
    poly(c, "#ffdc46", -26, -8, 5, 2, 26, -8);
    rect(c, "#fa9841", -25, -21, 50, 15, 9);
    for (let n of [-12, 0, 11]) disk(c, "white", n, -15, 2, 1);
  } else if (i === 4) {
    poly(c, "#bd6030", -25, -16, 25, -16, 0, 24);
    poly(c, "#ffd14a", -23, -15, 23, -15, 0, 20);
    line(c, "#de7a32", 9, -22, -16, 0, -19, 22, -16);
    line(c, "#ffbe60", 4, -22, -18, 0, -21, 22, -18);
    for (const [x, y] of [
      [-10, -7],
      [9, -6],
      [0, 6],
    ])
      disk(c, "#e14b42", x, y, 5);
  } else if (i === 5) {
    for (let j = 0; j < 6; j++)
      line(
        c,
        j % 2 ? "#ffd84e" : "#ffab2b",
        6,
        (j - 2.5) * 8,
        -20 - ((j * 5) % 11),
        (j - 2.5) * 5,
        11,
      );
    poly(c, "#e1364a", -24, -8, 0, -1, 24, -8, 18, 21, -18, 21);
    star(c, 0, 9, 9, "#ffed92");
  } else {
    poly(c, "#ef9341", -14, 0, 14, 0, 0, 27);
    disk(c, "#84efd0", 0, -4, 17);
    disk(c, "#ff88ac", 0, -19, 13);
    disk(c, "#e44859", 0, -32, 6);
  }
  c.restore();
}
export function cover(c, id) {
  if (id === "pond") return pondCover(c);
  const i = ["grove", "fort", "bistro", "prism", "jet"].indexOf(id);
  bg(
    c,
    ["#293264", "#17686a", "#e76565", "#332882", "#183981"][i],
    ["#582974", "#74cc90", "#ffd477", "#171133", "#10a9c0"][i],
  );
  for (let n = 0; n < 49; n++)
    star(c, (n * 137) % 713, (n * 37) % 480, 3 + (n % 8), "#ffffff70");
  if (i === 0) {
    for (let j = 0; j < 12; j++) {
      const a = (j * TAU) / 12;
      critter(c, 360 + 268 * Math.cos(a), 246 + 184 * Math.sin(a), 1.9, j);
    }
    disk(c, "#8df5ff55", 360, 245, 148);
    critter(c, 360, 250, 5.4, 1);
    star(c, 476, 145, 50);
  }
  if (i === 1) {
    const pts = [0, 120, 183, 120, 183, 340, 520, 340, 520, 125, 720, 125];
    line(c, "#224661", 80, ...pts);
    line(c, "#ffce86", 65, ...pts);
    for (let j = 0; j < 4; j++) critter(c, 110 + j * 94, 338, 1.6, j);
    for (let j = 0; j < 3; j++) {
      const x = 185 + j * 176;
      disk(c, "#152f4f", x, 180, 75);
      disk(c, colors[j + 1], x, 155, 67);
      poly(c, "#fffdd4", x, 78, x + 42, 148, x, 214, x - 42, 148);
      star(c, x, 139, 32, colors[j + 1]);
    }
  }
  if (i === 2) {
    for (let j = 0; j < 10; j++)
      rect(c, j % 2 ? "#fffbdd" : "#e54659", j * 72, -20, 72, 116, 25);
    critter(c, 355, 242, 5, 2);
    rect(c, "#b54949", 0, 318, 720, 162);
    for (let j = 0; j < 6; j++) food(c, 60 + 120 * j, 378, j, 1.92);
  }
  if (i === 4) {
    for (let j = 0; j < 28; j++)
      line(
        c,
        "#8ffcff65",
        5,
        (j * 73) % 725,
        (j * 37) % 440,
        (j * 73) % 725,
        ((j * 37) % 440) + 87,
      );
    ship(c, 165, 172, 2.3, "#ff6a87", Math.PI);
    ship(c, 570, 120, 2, "#ffb441", Math.PI);
    ship(c, 377, 276, 5.2, "#42fbe8", 0.24);
    star(c, 206, 349, 56);
  }
}

// Pond Hop artwork shared by the small library cover and the game.
export function frog(c, x, y, k = 1, leap = 0, blink = false) {
  c.save();
  c.translate(x, y);
  c.scale(k, k);
  const ink = "#143b46",
    lime = "#92ed51";
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    line(c, ink, 11, 12, 6, 21, 10, 18, 17 + 6 * leap);
    line(c, "#42b866", 7, 12, 6, 21, 10, 18, 17 + 6 * leap);
    disk(c, ink, 18, 17 + 6 * leap, 8, 4);
    disk(c, lime, 18, 16 + 6 * leap, 6, 3);
    c.restore();
  }
  disk(c, ink, 0, 6, 19, 16);
  disk(c, "#60cf56", 0, 6, 17, 14);
  disk(c, "#fff6ac", 0, 9, 13, 11);
  poly(c, ink, -11, 2, -32, 4, -27, 9, -32, 16, -8, 9);
  poly(c, "#ff643e", -11, 4, -28, 5, -24, 9, -28, 13, -9, 8);
  rect(c, ink, -18, 0, 36, 11, 5);
  rect(c, "#ff7339", -17, 1, 34, 8, 4);
  disk(c, ink, 0, -5, 24, 15);
  disk(c, lime, 0, -6, 22, 14);
  disk(c, "#dbff8e", 0, 2, 17, 6);
  for (const side of [-1, 1]) {
    const a = side * 13;
    disk(c, ink, a, -15, 11);
    disk(c, lime, a, -15, 9.3);
    disk(c, "#fffef3", a, -15, 7.5);
    if (blink) line(c, ink, 2.4, a - 4, -15, a + 4, -15);
    else {
      disk(c, ink, a, -15, 5.5);
      disk(c, "white", a - 1, -17, 2.2);
    }
    disk(c, "#ff907f", side * 17, -3, 4, 2.4);
    const hand = side * (14 + 10 * leap),
      hy = 14 - leap * 20;
    disk(c, ink, hand, hy, 5.8, 5);
    disk(c, lime, hand, hy - 1, 4.6, 4);
  }
  c.beginPath();
  c.arc(0, -5, 7, 0.23, Math.PI - 0.23);
  c.strokeStyle = ink;
  c.lineWidth = 2;
  c.stroke();
  c.restore();
}
export function lotus(c, x, y, k) {
  c.save();
  c.translate(x, y);
  c.scale(k, k);
  disk(c, "#104c6090", 0, 6, 42, 19);
  disk(c, "#217452", 0, 1, 42, 19);
  disk(c, "#8fe055", 0, -2, 40, 17);
  for (let i = -2; i <= 2; i++) {
    c.save();
    c.rotate(i * 0.54);
    disk(c, "#c63d76", 0, -15, 10, 19);
    disk(c, i % 2 ? "#ff89a9" : "#ffe0ed", 0, -17, 8, 18);
    c.restore();
  }
  disk(c, "#ffac27", 0, -4, 12, 8);
  disk(c, "#fff18b", 0, -7, 10, 5);
  c.restore();
}
export function pondCover(c) {
  bg(c, "#3958a7", "#24d6c2");
  disk(c, "#69edcc66", 360, 245, 220);
  for (let i = 0; i < 32; i++) {
    const x = (i * 173) % 720,
      y = (i * 47) % 480;
    rect(c, "#d6ffff55", x, y, 25 + (i % 5) * 9, 5, 3);
    if (i % 3 === 0) star(c, x, y, 8 + (i % 12));
  }
  lotus(c, 80, 170, 2);
  lotus(c, 650, 340, 2.5);
  lotus(c, 165, 480, 2.6);
  disk(c, "#0d687b", 360, 391, 169, 54);
  disk(c, "#76cf45", 360, 379, 164, 52);
  disk(c, "#b0f45c", 360, 370, 147, 46);
  disk(c, "#319c5a", 360, 375, 83, 22);
  frog(c, 360, 206, 5.75, 0.85);
  star(c, 542, 107, 35);
  star(c, 179, 280, 25);
  star(c, 593, 152, 13, "white");
}
