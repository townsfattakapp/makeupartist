// Shared by the server pages and the client ServiceForm (no 'use client', so servers can call it).

export interface PackageDraft {
  key: string;
  id?: string;
  name: string;
  description: string;
  price: string;
  durationMinutes: string;
  inclusions: string;
  isActive: boolean;
}

export function packageDrafts(p: { id: string; name: string; description: string | null; price: number | null; durationMinutes: number | null; inclusions: string[]; isActive: boolean }[]): PackageDraft[] {
  return p.map((x) => ({
    key: x.id,
    id: x.id,
    name: x.name,
    description: x.description ?? '',
    price: x.price === null ? '' : String(x.price),
    durationMinutes: x.durationMinutes === null ? '' : String(x.durationMinutes),
    inclusions: x.inclusions.join('\n'),
    isActive: x.isActive,
  }));
}
