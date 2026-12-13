// Academy application form: types shared by the client form and the server. No I/O and no
// 'use client', so both sides can import it.

/** The course value for “Not sure yet” (also used when there are no courses to choose from). */
export const NOT_SURE = 'NOT_SURE';

export interface ApplyBatch {
  id: string;
  label: string | null;
  schedule: string;
  seatsLeft: number;
}

export interface ApplyCourse {
  id: string;
  title: string;
  batches: ApplyBatch[];
}

export interface ApplyConfig {
  studioName: string;
  whatsapp: string | null;
  responseTimeHours: number;
  /** The studio's academy fee policy, when published. Shown with the consent. */
  feePolicy: string | null;
}
