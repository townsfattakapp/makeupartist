import 'server-only';
import { listServices } from '@/lib/server/domain/content';
import { listTeam } from '@/lib/server/domain/team';
import type { ServiceOption, TeamOption } from './BookingForm';

export async function bookingFormOptions(): Promise<{ services: ServiceOption[]; team: TeamOption[] }> {
  const [services, team] = await Promise.all([listServices(), listTeam({ activeOnly: true })]);
  return {
    services: services.map((s) => ({
      id: s.id,
      title: s.title,
      category: s.category,
      priceFrom: s.priceFrom,
      durationMinutes: s.durationMinutes,
      packages: s.packages.map((p) => ({ id: p.id, name: p.name, price: p.price, durationMinutes: p.durationMinutes })),
      addons: s.addons.map((a) => ({ id: a.id, name: a.name, price: a.price })),
    })),
    team: team.map((t) => ({ id: t.id, name: t.name, color: t.color, roleTitle: t.roleTitle })),
  };
}
