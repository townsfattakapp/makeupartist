import 'server-only';
import { listBatches, listCourses } from '@/lib/server/domain/academy';
import { listTeam } from '@/lib/server/domain/team';
import { seatsLabel } from '@/lib/academy';
import { formatDate } from '@/lib/format';
import type { CourseOption, TeamOption } from './types';

/**
 * Courses with their batches that can still take students, plus the team, for academy forms.
 * Fees are left out unless the user may see financial data.
 */
export async function academyFormOptions(showMoney: boolean): Promise<{ courses: CourseOption[]; team: TeamOption[] }> {
  const [courses, batches, team] = await Promise.all([listCourses(), listBatches({ statuses: ['OPEN', 'CLOSED'], upcomingOnly: true }), listTeam({ activeOnly: true })]);
  return {
    courses: courses.map((c) => ({
      id: c.id,
      title: c.title,
      fee: showMoney ? c.fee : null,
      batches: batches
        .filter((b) => b.courseId === c.id)
        .map((b) => ({
          id: b.id,
          label: `${b.label || `Starts ${formatDate(b.startDate)}`} · ${b.status === 'OPEN' ? seatsLabel(b.seatsLeft) : 'enrolment closed'}`,
          open: b.status === 'OPEN',
          seatsLeft: b.seatsLeft,
          fee: showMoney ? b.fee : null,
        })),
    })),
    team: team.map((t) => ({ id: t.id, name: t.name })),
  };
}
