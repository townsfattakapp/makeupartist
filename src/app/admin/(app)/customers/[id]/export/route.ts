import { getSessionUser } from '@/lib/server/auth/session';
import { can } from '@/lib/permissions';
import { exportCustomerData } from '@/lib/server/domain/customers';
import { audit } from '@/lib/server/security';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

/**
 * A copy of everything held about one customer, as JSON, for a client's data-access request.
 * Includes payments, so it needs `finance.view` as well as `customers.edit`.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response('Please sign in.', { status: 401, headers: NO_STORE });
  if (user.mustResetPassword) return new Response('Set a new password first.', { status: 403, headers: NO_STORE });
  if (!can(user.role, 'customers.edit') || !can(user.role, 'finance.view')) {
    return new Response('Your role cannot download customer data.', { status: 403, headers: NO_STORE });
  }
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found', { status: 404, headers: NO_STORE });
  const data = await exportCustomerData(id);
  if (!data) return new Response('Not found', { status: 404, headers: NO_STORE });
  await audit(user, 'export', 'customer', id, 'Downloaded a copy of a customer’s personal data');
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      ...NO_STORE,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="customer-data-${id.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
