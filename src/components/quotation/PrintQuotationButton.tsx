'use client';

import { Printer } from 'lucide-react';

/** Opens the print dialog, where the client can also save the quotation as a PDF. */
export function PrintQuotationButton({ className, label = 'Print or save as PDF' }: { className?: string; label?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.print()}>
      <Printer className="h-4 w-4" aria-hidden /> {label}
    </button>
  );
}
