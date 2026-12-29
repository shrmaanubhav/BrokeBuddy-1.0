import { BATCH_SIZE, FIRST_IMPORT_DAYS, OVERLAP_MS, createSmsSync } from "../src/sms/sync";
import { resultText, suggestResultText } from "../src/screens/SmsImportScreen";

jest.mock("../src/sms/inbox", () => ({ inbox: {}, smsSupported: () => false }));
jest.mock("../src/sms/useSmsSync", () => ({ useSmsSync: () => ({}) }));

const NOW = Date.parse("2026-12-24T06:30:00Z");
const DAY = 24 * 60 * 60 * 1000;

const fakeInbox = (messages, state = { enabled: true, lastSyncedAt: 0, lastCheckedAt: 0 }) => {
  const inbox = {
    state: { ...state },
    reads: [],
    getState: async () => ({ ...inbox.state }),
    setState: async (patch) => Object.assign(inbox.state, patch),
    read: async (since) => {
      inbox.reads.push(since);
      return messages.filter((m) => m.date > since);
    },
  };
  return inbox;
};

const fakeApi = ({ fail = false } = {}) => {
  const api = {
    batches: [],
    uploadSms: async (items) => {
      if (fail) throw new Error("Network Error");
      api.batches.push(items);
      return { inserted: items.length, duplicates: 0, accepted: items.map((i) => i.reference), rejected: [] };
    },
  };
  return api;
};

// A trivial parser: one item per message, reference from the body.
const parse = (m) => (m.body === "skip" ? null : { reference: m.body, amount: 1, debited: true, date: "2026-12-24" });
const msg = (body, date) => ({ id: body, sender: "SBIUPI", body, date });

describe("createSmsSync", () => {
  it("first import reads the last 90 days and moves the mark to the newest SMS", async () => {
    const inbox = fakeInbox([msg("A", NOW - 5 * DAY), msg("skip", NOW - 2 * DAY), msg("B", NOW - DAY)]);
    const api = fakeApi();
    const result = await createSmsSync({ inbox, api, parse, now: () => NOW }).run();
    expect(inbox.reads[0]).toBe(NOW - FIRST_IMPORT_DAYS * DAY);
    expect(result).toMatchObject({ read: 3, found: 2, inserted: 2, duplicates: 0, rejected: 0 });
    expect(inbox.state.lastSyncedAt).toBe(NOW - DAY);
    expect(inbox.state.lastCheckedAt).toBe(NOW);
  });

  it("later runs start just before the mark", async () => {
    const inbox = fakeInbox([], { enabled: true, lastSyncedAt: NOW - DAY, lastCheckedAt: 1 });
    await createSmsSync({ inbox, api: fakeApi(), parse, now: () => NOW }).run();
    expect(inbox.reads[0]).toBe(NOW - DAY - OVERLAP_MS);
    expect(inbox.state.lastSyncedAt).toBe(NOW - DAY);
  });

  it("keeps the mark when an upload fails, so the same SMS are tried again", async () => {
    const inbox = fakeInbox([msg("A", NOW - DAY)], { enabled: true, lastSyncedAt: NOW - 3 * DAY, lastCheckedAt: 5 });
    await expect(createSmsSync({ inbox, api: fakeApi({ fail: true }), parse, now: () => NOW }).run()).rejects.toThrow();
    expect(inbox.state).toMatchObject({ lastSyncedAt: NOW - 3 * DAY, lastCheckedAt: 5 });
  });

  it("uploads in batches the server accepts, once per reference", async () => {
    const messages = Array.from({ length: 450 }, (_, i) => msg(`R${i}`, NOW - DAY + i));
    messages.push(msg("R0", NOW - DAY + 999)); // same reference again
    const api = fakeApi();
    const result = await createSmsSync({ inbox: fakeInbox(messages), api, parse, now: () => NOW }).run();
    expect(api.batches.map((b) => b.length)).toEqual([BATCH_SIZE, BATCH_SIZE, 50]);
    expect(result.found).toBe(450);
  });
});

describe("resultText", () => {
  it("says what happened", () => {
    expect(resultText({ read: 0, found: 0 })).toBe("No new bank SMS.");
    expect(resultText({ read: 4, found: 0 })).toMatch(/none were completed payments/);
    expect(resultText({ read: 30, found: 12, inserted: 10, duplicates: 2, rejected: 0 })).toBe(
      "Found 12 transactions in 30 bank SMS: 10 new, 2 already imported."
    );
  });
});

describe("suggestResultText", () => {
  it("says how many got a suggestion, or why none did", () => {
    expect(suggestResultText({ checked: 40, updated: 12 })).toBe('Suggested categories for 12 payments. They show as "(suggested)" until you confirm or change them.');
    expect(suggestResultText({ checked: 1, updated: 1 })).toMatch(/^Suggested categories for 1 payment\./);
    expect(suggestResultText({ checked: 0, updated: 0 })).toBe("Every imported payment already has a category.");
    expect(suggestResultText({ checked: 5, updated: 0 })).toMatch(/^No suggestions for the 5 payments still marked Other/);
  });
});
