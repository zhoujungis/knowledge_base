const base = process.env.SHUGE_API_URL || 'http://localhost:8788';
const token = process.env.SHUGE_ADMIN_TOKEN || '';
if (!token) {
  console.error('Set SHUGE_ADMIN_TOKEN to run cleanup.');
  process.exit(1);
}
const response = await fetch(`${base.replace(/\/$/, '')}/api/admin/cleanup`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
});
const body = await response.text();
if (!response.ok) {
  console.error(body || `cleanup failed (${response.status})`);
  process.exit(1);
}
console.log(body);
