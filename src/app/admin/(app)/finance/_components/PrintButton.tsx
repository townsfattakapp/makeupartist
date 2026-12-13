'use client';

import { Printer } from 'lucide-react';
import { Button } from '@/components/admin/forms';

export function PrintButton({ label = 'Print', size = 'md' }: { label?: string; size?: 'sm' | 'md' }) {
  return (
    <Button type="button" size={size} className="no-print" onClick={() => window.print()}>
      <Printer className="h-4 w-4" /> {label}
    </Button>
  );
}

/** Print rules for pages inside the admin shell: hide navigation, let the page use the full sheet. */
export function PrintStyles() {
  return (
    <style>{`@media print {
  /* The admin sidebar is the only shell element without .no-print. */
  aside { display: none !important; }
  main { max-width: none !important; padding: 0 !important; }
  details > summary { display: none; }
  @page { margin: 14mm; }
}`}</style>
  );
}
