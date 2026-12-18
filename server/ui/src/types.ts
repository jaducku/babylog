export type FeedKind = "breast" | "formula" | "pumped";
export type Side = "left" | "right" | "both";
export type DiaperKind = "wet" | "dirty" | "both";

export interface Baby { id: string; name: string; birth_date: string | null }

export interface RecordRow {
  id: string;
  baby_id: string;
  baby_name: string;
  type: "feeding" | "diaper";
  at: string;
  local_time: string;
  local_date: string;
  feed_kind: FeedKind | null;
  side: Side | null;
  amount_ml: number | null;
  duration_min: number | null;
  diaper_kind: DiaperKind | null;
  stool_color: string | null;
  stool_texture: string | null;
  memo: string | null;
  created_by_name: string | null;
}

export interface Summary {
  date: string;
  feedings: number;
  formula_ml: number;
  pumped_ml: number;
  breast_min: number;
  diapers: number;
  wet: number;
  dirty: number;
}

export interface Member { name: string | null; email: string | null; role: string }

export type Dashboard =
  | { now: string; me: { name: string | null }; family: null }
  | {
      now: string;
      me: { name: string | null };
      family: { name: string; timezone: string; role: string; members: Member[] };
      babies: Baby[];
      baby: Baby | null;
      today: string;
      date: string;
      last: { feeding: RecordRow | null; diaper: RecordRow | null };
      summary: Summary;
      records: RecordRow[];
    };

export type Ready = Extract<Dashboard, { family: object }>;

/** get_records result: the feeding / diaper report screen. */
export interface RecordsView {
  view: "records";
  type: "feeding" | "diaper" | null;
  from: string;
  days: number;
  today: string;
  timezone: string;
  baby: { id: string; name: string } | null;
  babies: { id: string; name: string }[];
  summary: Summary[];
  records: RecordRow[];
  last: { feeding: RecordRow | null; diaper: RecordRow | null } | null;
}
