import { parseBankSms } from "./parser";

/**
 * One SMS import run: read new bank SMS, parse them on the phone, upload the
 * fields in batches, and only then move the "imported up to" mark forward.
 * If an upload fails, the mark stays put and the next run reads the same
 * messages again; the server ignores ones it already has (same reference).
 */

export const FIRST_IMPORT_DAYS = 90;
export const BATCH_SIZE = 200; // the server's limit per request
// Re-read a little before the mark, in case an SMS was stored out of order.
export const OVERLAP_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const createSmsSync = ({ inbox, api, parse = parseBankSms, now = () => Date.now() }) => ({
  /**
   * Returns { read, found, inserted, duplicates, rejected, lastSyncedAt }.
   * Throws (e.g. offline) without moving the mark.
   */
  async run() {
    const { lastSyncedAt } = await inbox.getState();
    const since = lastSyncedAt > 0 ? lastSyncedAt - OVERLAP_MS : now() - FIRST_IMPORT_DAYS * DAY_MS;
    const messages = await inbox.read(since);

    const byReference = new Map();
    for (const message of messages) {
      const item = parse(message);
      if (item && !byReference.has(item.reference)) byReference.set(item.reference, item);
    }
    const items = [...byReference.values()];

    const totals = { inserted: 0, duplicates: 0, rejected: 0 };
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const result = await api.uploadSms(items.slice(i, i + BATCH_SIZE));
      totals.inserted += result.inserted ?? 0;
      totals.duplicates += result.duplicates ?? 0;
      totals.rejected += result.rejected?.length ?? 0;
    }

    // Everything read is now on the server (or was refused for good), so the mark moves.
    const newest = messages.reduce((max, m) => Math.max(max, Number(m.date) || 0), lastSyncedAt || 0);
    const mark = Math.max(newest, lastSyncedAt || 0, since);
    const checkedAt = now();
    await inbox.setState({ lastSyncedAt: mark, lastCheckedAt: checkedAt });

    return { read: messages.length, found: items.length, ...totals, lastSyncedAt: mark, lastCheckedAt: checkedAt };
  },
});
