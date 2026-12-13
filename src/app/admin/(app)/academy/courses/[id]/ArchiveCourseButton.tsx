'use client';

import { useRouter } from 'next/navigation';
import { ConfirmAction } from '@/components/admin/overlay';
import { archiveCourseAction } from '../../actions';

export function ArchiveCourseButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      label="Archive"
      variant="ghost"
      title={`Archive ${title}?`}
      description="The course is removed from the website and from forms. Past batches, students and payments stay. Courses with open batches cannot be archived."
      confirmLabel="Archive course"
      confirmVariant="danger"
      success="Course archived."
      action={() => archiveCourseAction({ id })}
      onDone={() => router.push('/admin/academy/courses')}
    />
  );
}
