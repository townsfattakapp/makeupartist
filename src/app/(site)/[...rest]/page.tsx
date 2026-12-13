import { notFound } from 'next/navigation';

// Unknown public URLs render the site's own 404 page (with header and footer) instead of the bare default.
export default function UnknownPage(): never {
  notFound();
}
