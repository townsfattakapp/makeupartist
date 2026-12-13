import Link from 'next/link';

/**
 * Under a package choice when the chosen service has none: say so, and where packages are made
 * (each service's page under Website → Services), for those who can edit services.
 */
export function NoPackagesNote({ service, canEdit }: { service: { id: string; title: string }; canEdit: boolean }) {
  return (
    <p className="mt-1.5 text-[13px] text-muted">
      {service.title} has no packages yet.{' '}
      {canEdit ? (
        <Link href={`/admin/website/services/${service.id}#packages`} className="text-accent-ink underline underline-offset-2 hover:text-ink">
          Add packages to this service
        </Link>
      ) : (
        'Packages are added to each service under Website → Services.'
      )}
    </p>
  );
}
