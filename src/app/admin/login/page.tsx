import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/server/auth/session';
import { getSettings } from '@/lib/server/domain/settings';
import { LoginForm } from './LoginForm';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await getSessionUser();
  const { next } = await searchParams;
  const safeNext = next && next.startsWith('/admin') && !next.startsWith('//') ? next : '/admin';
  if (user) redirect(user.mustResetPassword ? '/admin/account?reset=1' : safeNext);
  const settings = await getSettings();

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-ink lg:block">
        {settings.heroImageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={settings.heroImageUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-55" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
        <div className="absolute bottom-10 left-10 right-10 text-white">
          <p className="display text-4xl">{settings.studioName}</p>
          <p className="mt-2 max-w-sm text-sm text-white/75">Leads, bookings, calendar and finances for the studio, in one place.</p>
        </div>
      </section>
      <section className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-sm">
          <p className="display text-3xl lg:hidden">{settings.studioName}</p>
          <h1 className="mt-6 text-xl font-semibold lg:mt-0">Sign in to the studio</h1>
          <p className="mt-1 text-sm text-muted">Use the email and password your studio owner set up for you.</p>
          <LoginForm next={safeNext} />
          <p className="mt-8 text-[13px] text-muted">
            Forgot your password? Ask the studio owner to reset it from Settings → Team access.
          </p>
        </div>
      </section>
    </main>
  );
}
