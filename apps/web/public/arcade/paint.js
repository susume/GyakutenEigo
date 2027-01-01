export function box(c, color, x, y, w, h) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}
export function poly(c, color, ...points) {
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  c.closePath();
  c.fill();
}
export function dot(c, color, x, y, r) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
export function sky(c, a, b) {
  const fill = c.createLinearGradient(0, 0, 0, 320);
  fill.addColorStop(0, a);
  fill.addColorStop(1, b);
  box(c, fill, 0, 0, 800, 420);
}
export function label(c, text, x, y, size = 20) {
  c.font = "bold " + size + "px system-ui";
  c.textAlign = "center";
  c.lineWidth = 4;
  c.strokeStyle = "#102142";
  c.strokeText(text, x, y);
  c.fillStyle = "white";
  c.fillText(text, x, y);
}
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
