const base = process.env.SHUGE_API_URL || 'http://localhost:8788';
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/i.test(base);
const token = process.env.BOOTSTRAP_TOKEN || (local ? 'local-seed' : '');
if (!token) {
  console.error('Set BOOTSTRAP_TOKEN before seeding a non-local Pages URL.');
  process.exit(1);
}
const response = await fetch(`${base.replace(/\/$/, '')}/api/bootstrap/init-demo`, {
  method: 'POST',
  headers: { 'X-Shuge-Bootstrap': token },
});
const body = await response.text();
if (!response.ok) {
  console.error(body || `seed failed (${response.status})`);
  process.exit(1);
}
console.log(body);
