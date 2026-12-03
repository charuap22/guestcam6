/**
 * Upload and download windows of an event.
 *
 * Each plan's Stripe product metadata says how long its events stay open:
 *   upload_months   - guests and the host can add photos, videos and
 *                     guestbook messages (events.uploadsCloseAt)
 *   download_months - the host and guests can see and download them
 *                     (events.siteCloses)
 * Both count from when the event is created. They're read from
 * products/{planId}.metadata, which stripeWebhook / "Sync from Stripe" keep
 * in step with Stripe, so changing the months in Stripe changes new events.
 * A missing or invalid value means 12 months.
 *
 * The Firestore and Storage rules enforce the dates. A null date means the
 * window never closes (the Free Demo). The site admin can move either date
 * in the admin panel.
 */

const DEFAULT_MONTHS = 12;

/**
 * Whole months from a plan's metadata, or the default.
 * @param {object|undefined} productData products/{planId} data
 * @param {string} key "upload_months" or "download_months"
 * @return {number}
 */
function monthsFrom(productData, key) {
  const raw = ((productData || {}).metadata || {})[key];
  const value = Number(typeof raw === "string" ? raw.trim() : raw);
  if (raw === undefined || raw === null || raw === "" ||
      !Number.isFinite(value) || value <= 0) {
    return DEFAULT_MONTHS;
  }
  return Math.floor(value);
}

/**
 * `date` plus `months` calendar months (UTC). A day that doesn't exist in
 * the target month becomes that month's last day (Jan 31 + 1 -> Feb 28/29).
 * @param {Date} date
 * @param {number} months
 * @return {Date}
 */
function addMonths(date, months) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(
    d.getUTCFullYear(), d.getUTCMonth() + 1, 0,
  )).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/**
 * The close dates for an event on this plan, created at `start`.
 * Uploads never stay open after downloads close.
 * @param {object|undefined} productData
 * @param {Date} start
 * @return {{uploadsCloseAt: Date, siteCloses: Date}}
 */
function eventWindows(productData, start) {
  const downloadMonths = monthsFrom(productData, "download_months");
  const siteCloses = addMonths(start, downloadMonths);
  const uploads = addMonths(start, monthsFrom(productData, "upload_months"));
  return {
    uploadsCloseAt: uploads < siteCloses ? uploads : siteCloses,
    siteCloses,
  };
}

module.exports = {
  DEFAULT_MONTHS,
  addMonths,
  eventWindows,
  monthsFrom,
};
