// Run by Hostinger's Cron Jobs (hPanel → Advanced → Cron Jobs) as a
// Node.js job pointed at this file — see /api/cron/generate-recurring-lessons
// for what it actually does and why it needs to run regularly. Just calls
// that route over HTTP instead of duplicating its logic, so there's only
// one place the real work lives.
const BASE_URL = process.env.APP_BASE_URL || "https://portal.upfrontidiomas.com.br";

const headers = process.env.CRON_SECRET
  ? { Authorization: `Bearer ${process.env.CRON_SECRET}` }
  : {};

fetch(`${BASE_URL}/api/cron/generate-recurring-lessons`, { headers })
  .then(async (res) => {
    const body = await res.json().catch(() => ({}));
    console.log("generate-recurring-lessons:", res.status, body);
    if (!res.ok) process.exit(1);
  })
  .catch((err) => {
    console.error("generate-recurring-lessons failed:", err);
    process.exit(1);
  });
