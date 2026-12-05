// Inbox types shared by the use cases and the read adapter (CR-014 step 1).
export type InboxSide = 'Supply' | 'Demand' | 'Unsure' | 'NotRelevant';
export type InboxSort =
  | 'default'
  | 'review'
  | `${'' | '-'}${'side' | 'type' | 'locality' | 'config' | 'area' | 'price' | 'advertiser' | 'seenIn' | 'matches' | 'state'}`;

export interface InboxFilter {
  ids?: string[] | undefined;
  tile?: 'newToday' | 'readyToList' | 'needsSide' | 'enquiriesToCall' | undefined;
  side?: ('Supply' | 'Demand' | 'Unsure')[] | undefined;
  locality?: string[] | undefined;
  segment?: string[] | undefined;
  deal?: 'Resale' | 'Lease' | 'NewProject' | undefined;
  ownerOnly?: boolean | undefined;
  readyToList?: boolean | undefined;
  todaysFile?: boolean | undefined;
  hasPhone?: boolean | undefined;
  priceMissing?: boolean | undefined;
  scope?: 'mumbai' | 'all' | 'other' | undefined;
  includeNotRelevant?: boolean | undefined;
  /** CR-014 step 6 (brief 15.4): only records a person must decide. */
  review?: boolean | undefined;
  q?: string | undefined;
}

/** One row as the read adapter returns it (snake_case, before presentation). */
export interface InboxQueryRow {
  subject_type: 'offer' | 'demand';
  id: string;
  code: string;
  created_at: Date;
  side: InboxSide;
  segment: string | null;
  deal_types: string[];
  market: string | null;
  property_types: string[];
  localities: string[];
  bhk_min: number | null;
  bhk_max: number | null;
  area_sqft_min: number | null;
  area_sqft_max: number | null;
  area_basis: 'Carpet' | 'Builtup' | 'Saleable' | null;
  price_kind: 'sale' | 'rent' | 'budget' | 'budget_rent';
  price_min: number | null;
  price_max: number | null;
  price_text: string | null;
  person_id: string | null;
  person_name: string | null;
  name_initials: string | null;
  company_name: string | null;
  party_type: string | null;
  source_name: string | null;
  source_date: string | null;
  seen_on: string | null;
  times_seen: number | null;
  match_count: number;
  has_new_match: boolean;
  state: 'New' | 'Called' | 'Verified' | 'Listed anonymous' | 'Listed with details' | 'Not relevant';
  review_reason: string | null;
  review_reason_code: string | null;
  needs_review: boolean;
  ready_to_list: boolean;
  enquiry_waiting: boolean;
  has_contact: boolean;
  today: boolean;
  outside: boolean;
  tags: string[];
  row_flags: string[];
  region: string | null;
  business: string | null;
  /** CR-014 step 3: stored completeness score, 0 to 10. */
  completeness: number;
  /** CR-014 step 4: why the List button is greyed (from listings). */
  list_block_reason: string | null;
  /** CR-014 step 6: Review group 1 to 5 (brief 15.4), null when nothing is waiting. */
  review_group: 1 | 2 | 3 | 4 | 5 | null;
}

export interface InboxContactRow {
  person_id: string;
  phones: string[];
  whatsapp: string | null;
  emails: string[];
  linked_records: number;
}

export interface InboxTileCounts {
  newToday: number;
  newSupply: number;
  newDemand: number;
  readyToList: number;
  needsSide: number;
  needsSideToday: number;
  enquiriesToCall: number;
  newMatches: number;
}
