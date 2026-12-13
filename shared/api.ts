import type { Channel, Flag, Shift, ShiftInput, ShiftTotals } from "./recon";

export interface Me {
  id: number;
  name: string;
  username: string;
  role: "store" | "admin";
  store: StoreInfo | null;
}

export interface StoreInfo {
  id: number;
  code: string;
  name: string;
  city: string;
  terminals: { tid: string; channel: Channel }[];
}

export interface SubmissionSummary extends ShiftTotals {
  id: number;
  storeId: number;
  businessDate: string;
  shift: Shift;
  submittedAt: number;
  submittedBy: string;
  late: boolean;
  flags: Flag[];
}

export interface SubmissionDetail extends SubmissionSummary {
  input: ShiftInput;
  storeName: string;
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

export interface DayPoint {
  date: string;
  net: number;
  cash: number;
  card: number; // card terminal recon
  other: number; // delivery apps + app payments
  cashDiff: number;
  cardDiff: number;
}

export interface StoreRow {
  id: number;
  code: string;
  name: string;
  city: string;
  net: number;
  cash: number;
  card: number;
  other: number;
  cashDiff: number;
  cardDiff: number;
  cashShare: number; // 0..1
  shifts: number;
  flags: number;
  highFlags: number;
  today: Record<Shift, "done" | "late" | "pending" | "missing">;
}

export interface FlagRow {
  storeId: number;
  storeName: string;
  date: string;
  shift: Shift | "day"; // "day" for checks over the whole business day
  submissionId: number | null;
  flag: Flag;
}

export interface Overview {
  from: string;
  to: string;
  businessDate: string;
  totals: Omit<DayPoint, "date"> & { shifts: number };
  previous: { net: number; cashDiff: number }; // same-length period before `from`, only shifts that are also due now
  days: DayPoint[];
  stores: StoreRow[];
  flags: FlagRow[];
}

export interface StoreDetail {
  store: StoreInfo;
  from: string;
  to: string;
  submissions: SubmissionSummary[];
}
