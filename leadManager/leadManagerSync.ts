// Lead Manager sync: collects new Lead Manager leads for the Excel export.
// Only sends read-only data requests. It never touches the page or the BuyLeads automation.

/// <reference types="chrome" />

import { STORAGE_KEYS } from '../constants/storage';
import type { LeadManagerRecord, LeadManagerSyncState } from './leadManagerExport';

const LM_FIRST_RUN_DELAY_MS = 20 * 1000;
const LM_SYNC_INTERVAL_MS = 3 * 60 * 1000;
const LM_MIN_GAP_BETWEEN_RUNS_MS = 150 * 1000;
const LM_REQUEST_GAP_MS = 700;
const LM_PAGE_SIZE = 50;
const LM_MAX_PAGES_PER_RUN = 10;
const LM_MAX_CONTACTS_PER_RUN = 20;
const LM_MAX_SEEN_CONTACTS = 500;
const LM_CONVERSATION_MESSAGES = 25;
const LM_LOCK_NAME = 'indiamart_lead_manager_sync';

// Original lead messages only: purchased BuyLeads (BL/B) and enquiries (ENQ/W).
// Phone-call logs (PNS, type P), seller replies, notes and product views are excluded.
const LM_LEAD_REF_TYPES = ['BL', 'ENQ'];
const LM_LEAD_QUERY_TYPES = ['B', 'W'];

const lmDelay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const lmText = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value).trim();

const lmPost = async (endpoint: string, body: Record<string, unknown>): Promise<any> => {
  const response = await fetch(`${location.origin}/lmsreact/${endpoint}?req_src=sv`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error(`${endpoint} returned HTTP ${response.status}`);
  }
  return response.json();
};

// Lead Manager dates are "YYYY-MM-DD HH:mm:ss" (contacts) or "DD-MM-YYYY HH:mm:ss" (messages).
const lmParseDate = (value: unknown): number | null => {
  const match = lmText(value).match(/^(\d{1,4})-(\d{1,2})-(\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return null;
  const yearFirst = match[1].length === 4;
  const year = Number(yearFirst ? match[1] : match[3]);
  const day = Number(yearFirst ? match[3] : match[1]);
  const time = new Date(year, Number(match[2]) - 1, day, Number(match[4] || 0), Number(match[5] || 0), Number(match[6] || 0)).getTime();
  return Number.isNaN(time) ? null : time;
};

const lmFormatDate = (value: unknown): string => {
  const time = lmParseDate(value);
  if (time === null) return lmText(value);
  const date = new Date(time);
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
};

const lmFormatPhone = (country: unknown, phone: unknown): string => {
  const digits = lmText(phone).replace(/\D/g, '');
  if (!digits) return '';
  const code = lmText(country).replace(/\D/g, '');
  return code ? `${code}-${digits}` : digits;
};

const lmLabelledLines = (details: unknown): string[] => {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return [];
  return Object.entries(details as Record<string, unknown>)
    .filter(([, value]) => lmText(value) && typeof value !== 'object')
    .map(([label, value]) => `${label} : ${lmText(value)}`);
};

const lmBuildRequirement = (message: any): string => {
  let parsed: any = message.msg_text_json;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = { message_text: parsed };
    }
  }
  const product = lmText(message.msg_prod_name);
  const lines = [
    product ? `Requirement for ${product}` : '',
    ...lmLabelledLines(parsed?.isq),
    ...lmLabelledLines(parsed?.additional_details),
    lmText(parsed?.message_text),
  ];
  return lines.filter(Boolean).join('\n');
};

const lmIsNewEnquiry = (message: any, contact: any, goLiveAt: number): boolean => {
  if (!LM_LEAD_REF_TYPES.includes(lmText(message.msg_ref_type))) return false;
  if (!LM_LEAD_QUERY_TYPES.includes(lmText(message.msg_query_type))) return false;
  if (!lmText(message.msg_query_id)) return false;
  // A contact added after go-live is new as a whole: a purchased BuyLead can carry an older posting date.
  const contactAddedAt = lmParseDate(contact.contacts_add_date);
  if (contactAddedAt !== null && contactAddedAt >= goLiveAt) return true;
  const messageAt = lmParseDate(message.msg_date);
  return messageAt !== null && messageAt >= goLiveAt;
};

const lmBuildRecord = (message: any, contact: any, detail: any): LeadManagerRecord => {
  const glid = lmText(contact.contacts_glid);
  const queryId = lmText(message.msg_query_id);
  return {
    id: `${glid}:${queryId}`,
    capturedAt: Date.now(),
    date: lmFormatDate(message.msg_date),
    clientName: lmText(detail.contacts_name || contact.contacts_name),
    companyName: lmText(detail.contacts_company || contact.contacts_company),
    phone: lmFormatPhone(detail.contact_ph_country || contact.contact_ph_country, detail.contacts_mobile1 || contact.contacts_mobile1),
    productName: lmText(message.msg_prod_name),
    requirement: lmBuildRequirement(message),
    address: lmText(detail.contacts_address),
    city: lmText(detail.contact_city || contact.contact_city),
    state: lmText(detail.contact_state || contact.contact_state),
    country: lmText(detail.contact_country_iso),
    email: lmText(detail.contacts_email1),
    email2: lmText(detail.contacts_email2),
    phone2: lmFormatPhone(detail.contact_ph_country || contact.contact_ph_country, detail.contacts_mobile2 || detail.contacts_phone2),
    type: lmText(message.msg_query_type),
  };
};

const lmFetchContactPage = async (start: number, cursor: string): Promise<any[]> => {
  const json = await lmPost('getContactList', {
    start,
    end: start + LM_PAGE_SIZE - 1,
    type: 0,
    last_contact_date: cursor,
    is_removed_from_inbox: '1',
  });
  if (!Array.isArray(json?.result)) {
    throw new Error('Lead Manager contact list was not returned');
  }
  return json.result;
};

const lmLoadState = async (): Promise<LeadManagerSyncState | undefined> => {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.LEAD_MANAGER_SYNC_STATE);
  return stored[STORAGE_KEYS.LEAD_MANAGER_SYNC_STATE] as LeadManagerSyncState | undefined;
};

const lmSaveState = (state: LeadManagerSyncState) =>
  chrome.storage.local.set({ [STORAGE_KEYS.LEAD_MANAGER_SYNC_STATE]: state });

const lmAddRecords = async (records: LeadManagerRecord[]): Promise<void> => {
  if (records.length === 0) return;
  const stored = await chrome.storage.local.get(STORAGE_KEYS.LEAD_MANAGER_RECORDS);
  const existing: LeadManagerRecord[] = stored[STORAGE_KEYS.LEAD_MANAGER_RECORDS] || [];
  const knownIds = new Set(existing.map((record) => record.id));
  const added = records.filter((record) => !knownIds.has(record.id));
  if (added.length > 0) {
    await chrome.storage.local.set({ [STORAGE_KEYS.LEAD_MANAGER_RECORDS]: [...existing, ...added] });
  }
};

// Contacts whose last activity changed since they were last processed, newest first.
const lmFindChangedContacts = async (state: LeadManagerSyncState): Promise<any[]> => {
  const changed: any[] = [];
  let cursor = '';
  for (let page = 0; page < LM_MAX_PAGES_PER_RUN; page += 1) {
    const contacts = await lmFetchContactPage(page * LM_PAGE_SIZE + 1, cursor);
    for (const contact of contacts) {
      const lastContact = lmText(contact.last_contact_date);
      const lastContactAt = lmParseDate(lastContact);
      // The list is sorted by activity, so everything after these points is unchanged.
      if (state.seen[lmText(contact.contacts_glid)] === lastContact) return changed;
      if (lastContactAt !== null && lastContactAt < state.goLiveAt) return changed;
      changed.push(contact);
    }
    if (contacts.length < LM_PAGE_SIZE) return changed;
    cursor = lmText(contacts[contacts.length - 1].last_contact_date);
    await lmDelay(LM_REQUEST_GAP_MS);
  }
  return changed;
};

const lmProcessContact = async (contact: any, goLiveAt: number): Promise<number> => {
  const glid = lmText(contact.contacts_glid);
  const conversation = await lmPost('getConversationDetail', { glid, end: LM_CONVERSATION_MESSAGES });
  const messages: any[] = Array.isArray(conversation?.response?.result) ? conversation.response.result : [];
  const enquiries = messages.filter((message) => lmIsNewEnquiry(message, contact, goLiveAt));
  if (enquiries.length === 0) return 0;

  await lmDelay(LM_REQUEST_GAP_MS);
  const detailResponse = await lmPost('getContactDetail', { glid });
  const detail = detailResponse?.result || {};
  // Oldest enquiry first, so rows follow the order the leads arrived in.
  await lmAddRecords(enquiries.reverse().map((message) => lmBuildRecord(message, contact, detail)));
  return enquiries.length;
};

const lmRememberContact = (state: LeadManagerSyncState, contact: any) => {
  const glid = lmText(contact.contacts_glid);
  delete state.seen[glid];
  state.seen[glid] = lmText(contact.last_contact_date);
  const ids = Object.keys(state.seen);
  if (ids.length > LM_MAX_SEEN_CONTACTS) {
    delete state.seen[ids[0]];
  }
};

const lmRunSync = async (): Promise<void> => {
  const state = await lmLoadState();

  if (!state) {
    // First run is the go-live point: remember what is already there and collect nothing from it.
    const goLiveAt = Date.now();
    const contacts = await lmFetchContactPage(1, '');
    const seen: Record<string, string> = {};
    contacts.slice().reverse().forEach((contact) => {
      seen[lmText(contact.contacts_glid)] = lmText(contact.last_contact_date);
    });
    await lmSaveState({ goLiveAt, seen, lastRunAt: goLiveAt, lastSuccessAt: goLiveAt, lastError: '' });
    console.log('[Content] LeadManagerSync: go-live point saved, contacts remembered:', contacts.length);
    return;
  }

  if (Date.now() - state.lastRunAt < LM_MIN_GAP_BETWEEN_RUNS_MS) return;
  state.lastRunAt = Date.now();
  await lmSaveState(state);

  try {
    const changed = await lmFindChangedContacts(state);
    // Oldest first, so anything over the per-run limit is simply picked up on the next run.
    const batch = changed.reverse().slice(0, LM_MAX_CONTACTS_PER_RUN);
    let added = 0;
    let failed = 0;
    let firstError = '';
    for (const contact of batch) {
      await lmDelay(LM_REQUEST_GAP_MS);
      try {
        added += await lmProcessContact(contact, state.goLiveAt);
        lmRememberContact(state, contact);
        await lmSaveState(state);
      } catch (error) {
        // Not remembered, so this contact is retried on the next run.
        failed += 1;
        firstError = firstError || (error as Error).message;
      }
    }
    state.lastError = failed > 0 ? `${failed} contact(s) failed: ${firstError}` : '';
    if (failed === 0) state.lastSuccessAt = Date.now();
    await lmSaveState(state);
    console.log('[Content] LeadManagerSync: changed contacts:', changed.length, '| processed:', batch.length, '| enquiries found:', added, '| failed:', failed);
  } catch (error) {
    state.lastError = (error as Error).message;
    await lmSaveState(state);
    console.log('[Content] LeadManagerSync: run failed:', state.lastError);
  }
};

const lmRunWithLock = async (): Promise<void> => {
  // Every IndiaMART tab runs this script; the lock lets only one tab sync at a time.
  if (navigator.locks) {
    await navigator.locks.request(LM_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (lock) await lmRunSync();
    });
    return;
  }
  await lmRunSync();
};

export const startLeadManagerSync = (): void => {
  const run = () => {
    lmRunWithLock().catch((error) => {
      console.log('[Content] LeadManagerSync: could not run:', (error as Error)?.message);
    });
  };
  setTimeout(run, LM_FIRST_RUN_DELAY_MS);
  setInterval(run, LM_SYNC_INTERVAL_MS);
};
