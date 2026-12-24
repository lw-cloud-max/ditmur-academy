import { CalendarDays } from 'lucide-react';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import MobileNav from './MobileNav';
import LogoutButton from './LogoutButton';
import HeaderCrumbs from './HeaderCrumbs';
import BackButton from './BackButton';
import QuickSearch from './QuickSearch';

export default async function Header() {
  const session = await auth();
  const userRole = session?.user?.role || "GUEST";
  let userName = session?.user?.name || "Guest User";
  // JWT sessions created before the student-login fix still say "Test Student".
  // Resolve the actual name for the header, without exposing other students.
  if (userRole === 'STUDENT' && session?.user?.id) {
    const student = await prisma.student.findUnique({
      where: { id: session.user.id }, select: { firstName: true, lastName: true }
    });
    userName = student ? `${student.firstName} ${student.lastName}` : 'Student';
  }
  
  // Format the initials for the avatar (e.g. "Jane Doe" -> "JD")
  const getInitials = (name: string) => {
    return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || "U";
  };

  return (
    <header className="sticky top-0 z-40 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md lg:px-8">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <MobileNav />
        <BackButton />
        <HeaderCrumbs />
        <QuickSearch role={userRole} userId={session?.user?.id || ''} staffRole={session?.user?.staffRole || ''} />
      </div>
      
      <div className="flex items-center gap-3">
        <span className="hidden items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-500 xl:flex">
          <CalendarDays className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
          {new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
        </span>
        <div className="flex items-center gap-3 border-l border-slate-200 pl-3 ml-1">
          <div className="hidden text-right lg:block">
            <p className="text-sm font-bold text-slate-800">{userName}</p>
            <p className="text-[10px] font-black uppercase tracking-wider text-brand-600">{session?.user?.staffRole === 'ACCOUNTANT_TEACHER' ? 'ACCOUNTANT & TEACHER' : userRole}</p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-sm font-black text-brand-700 shadow-[inset_0_0_0_1px_var(--color-brand-100)]">
            {getInitials(userName)}
          </div>
          
          {/* Logout Button */}
          <LogoutButton />
        </div>
      </div>
    </header>
  );
}
