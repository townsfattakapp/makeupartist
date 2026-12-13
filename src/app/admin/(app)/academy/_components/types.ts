// Plain option shapes passed from academy server pages to client forms.

export interface BatchOption {
  id: string;
  label: string;
  open: boolean;
  seatsLeft: number;
  fee: number | null;
}

export interface CourseOption {
  id: string;
  title: string;
  fee: number | null;
  batches: BatchOption[];
}

export interface TeamOption {
  id: string;
  name: string;
}
