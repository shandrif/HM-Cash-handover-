import type { Channel, Flag, Settings, Shift, ShiftInput, ShiftTotals } from "./recon";

export interface Me {
  id: number;
  name: string;
  username: string;
  role: "store" | "admin";
  mustChange: boolean;
  store: StoreInfo | null;
  settings: Settings;
}

export interface StoreOps {
  region: string;
  city: string;
  areaManager: string;
  rom: string; // regional ops manager
}

export interface StoreInfo extends StoreOps {
  id: number;
  code: string;
  name: string;
  terminals: { tid: string; channel: Channel; onlinePos?: boolean }[];
  /** rings employee drinks up on the till, so the form asks for them */
  employeeDrinks?: boolean;
  /** a test store: never part of the real figures */
  test?: boolean;
}

/** For the night shift, the totals are the night's own share (full day − morning); `day` holds the full day. */
export interface SubmissionSummary extends ShiftTotals {
  id: number;
  storeId: number;
  businessDate: string;
  shift: Shift;
  submittedAt: number;
  submittedBy: string;
  /** 1 for the first handover; higher when the shift was submitted again */
  version: number;
  /** set when a later handover replaced this one */
  replacedAt: number | null;
  late: boolean;
  flags: Flag[];
  day: ShiftTotals | null;
}

export interface SubmissionDetail extends SubmissionSummary {
  input: ShiftInput;
  morningInput: ShiftInput | null;
  storeName: string;
  /** every handover for this shift, newest first */
  versions: SubmissionSummary[];
}

export interface ShiftSlot {
  shift: Shift;
  deadline: number;
  submission: SubmissionSummary | null;
  editable: boolean;
}

export interface StoreToday {
  businessDate: string;
  now: number;
  slots: ShiftSlot[];
  history: SubmissionSummary[];
}

export interface ShiftFormData {
  input: ShiftInput | null;
  summary: SubmissionSummary | null;
  morning: ShiftTotals | null; // for the night form: what the morning already handed over
  deadline: number;
  editable: boolean;
}

export interface DayPoint {
  date: string;
  net: number;
  cash: number;
  card: number; // card machine settlements
  online: number; // record only
  cashDiff: number;
}

export interface StoreRow extends StoreOps {
  id: number;
  code: string;
  name: string;
  net: number;
  cash: number;
  card: number;
  online: number;
  cashDiff: number;
  cashShare: number; // 0..1
  shifts: number;
  flags: number;
  highFlags: number;
  /** each shift's status on the last day of the range (`to`) */
  today: Record<Shift, "done" | "late" | "pending" | "missing">;
}

export interface FlagRow {
  storeId: number;
  storeName: string;
  storeCode: string;
  date: string;
  shift: Shift | "day"; // "day" for checks over the whole business day
  submissionId: number | null;
  flag: Flag;
}

export interface Overview {
  from: string;
  to: string;
  businessDate: string;
  demo: boolean; // generated history loaded by scripts/demo-history.ts, not real handovers
  totals: Omit<DayPoint, "date"> & { shifts: number };
  previous: { net: number; cashDiff: number }; // same-length period before `from`, only shifts that are also due now
  days: DayPoint[];
  stores: StoreRow[];
  flags: FlagRow[];
  structure: (StoreOps & { code: string })[]; // every active store, for the filter menus
}

export interface StoreDetail {
  store: StoreInfo;
  from: string;
  to: string;
  submissions: SubmissionSummary[];
}

export interface UserRow {
  id: number;
  username: string;
  name: string;
  role: "store" | "admin";
  active: boolean;
  mustChange: boolean;
  lastLoginAt: number | null;
  storeCode: string | null;
  storeName: string | null;
  city: string | null;
}

/** One-time passwords are only ever returned once, right after they are generated. */
export interface IssuedLogin {
  username: string;
  name: string;
  password: string;
}

export interface ImportResult {
  created: number;
  updated: number;
  logins: IssuedLogin[];
}
