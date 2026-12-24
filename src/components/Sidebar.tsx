"use client";

import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import GroupedMenu, { type MenuItem } from './GroupedMenu';
import { 
  LayoutDashboard, UserPlus, MonitorPlay, Users, UserCircle, 
  GraduationCap, CalendarDays, ClipboardCheck, FileSpreadsheet,
  Settings2, BookOpen, MessageSquare, MessageCircle, Mail, CreditCard, HelpCircle,
  Settings, School, Trophy, Gamepad2, Lightbulb, Bot, Award, FolderOpen, Video, Database, Lock
} from 'lucide-react';

export default function Sidebar({ isMobile = false }: { isMobile?: boolean }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  
  // Default to STAFF if session hasn't loaded yet
  const userRole = session?.user?.role || 'STAFF';

  // 1. ADMIN / STAFF MENU
  const staffMenu = [
    { name: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { name: 'Admissions', icon: UserPlus, path: '/admissions' },
    { name: 'Students', icon: Users, path: '/students' },
    { name: 'Parents', icon: UserCircle, path: '/parents' },
    { name: 'Staff', icon: GraduationCap, path: '/staff' },
    { name: 'Classes', icon: School, path: '/classes' },
    { name: 'Timetable', icon: CalendarDays, path: '/timetable' },
    { name: 'School Calendar', icon: CalendarDays, path: '/calendar' },
    { name: 'Attendance', icon: ClipboardCheck, path: '/school-attendance' },  
    { name: 'SMS Notifications', icon: MessageSquare, path: '/sms-notifications' },
    { name: 'Email Center', icon: Mail, path: '/email-center' },
    { name: 'Behavior System', icon: Award, path: '/behavior' },
    { name: 'Question Bank', icon: Database, path: '/question-bank' },
    { name: 'Exam Practice', icon: BookOpen, path: '/exam-practice' },
    { name: 'Internal Exams', icon: BookOpen, path: '/internal-exams-new', isNew: true },
    { name: 'Student Portfolios', icon: FolderOpen, path: '/portfolio' },
    { name: 'Video Meetings', icon: Video, path: '/video-meetings' },
    { name: 'Broadsheet', icon: FileSpreadsheet, path: '/broadsheet' },
    { name: 'Assessment Format', icon: Settings2, path: '/assessment-format' },
    { name: 'Entrance Exam', icon: MonitorPlay, path: '/entrance-exam' },
    { name: 'CBT Portal', icon: MonitorPlay, path: '/cbt' },

    { name: 'Study Hub', icon: Gamepad2, path: '/study-hub', isFun: true },
    { name: 'Lesson Notes', icon: BookOpen, path: '/lesson-notes' },
    { name: 'Hall of Fame', icon: Trophy, path: '/hall-of-fame', isFun: true },
    { name: 'Daily Trivia', icon: Lightbulb, path: '/trivia', isFun: true },
    { name: 'Parent Chat', icon: MessageCircle, path: '/chat' },
    { name: 'Messaging', icon: MessageSquare, path: '/messaging' },
    { name: 'Payments', icon: CreditCard, path: '/payments' },
    { name: 'Configuration', icon: Settings, path: '/configuration' },
    { name: 'Change Password', icon: Lock, path: '/change-password' },
    { name: 'Help', icon: HelpCircle, path: '/help' },
  ];

  // 2. STUDENT MENU
  const studentMenu = [
    { name: 'My Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { name: 'AI Tutor', icon: Bot, path: '/ai-tutor' },
    { name: 'My Exams', icon: BookOpen, path: '/my-exams', isNew: true },
    { name: 'Exam Practice', icon: BookOpen, path: '/exam-practice' },
    { name: 'My Portfolio', icon: FolderOpen, path: '/portfolio' },
    { name: 'Join Meetings', icon: Video, path: '/video-meetings' },
    { name: 'My Timetable', icon: CalendarDays, path: '/timetable' },

    { name: 'My Results', icon: GraduationCap, path: session?.user?.id ? `/reportsheet/${encodeURIComponent(session.user.id)}` : '/dashboard' },
    { name: 'Study Hub', icon: Gamepad2, path: '/study-hub', isFun: true },
    { name: 'Hall of Fame', icon: Trophy, path: '/hall-of-fame', isFun: true },
    { name: 'Daily Trivia', icon: Lightbulb, path: '/trivia', isFun: true },
    { name: 'Change Password', icon: Lock, path: '/change-password' },
  ];

  // 3. PARENT MENU
  const parentMenu = [
    { name: 'Parent Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { name: 'My Children', icon: Users, path: '/students' },
    { name: 'Teacher Chat', icon: MessageCircle, path: '/chat' },
    { name: 'Join Meetings', icon: Video, path: '/video-meetings', isNew: true },
    { name: 'Child Portfolio', icon: FolderOpen, path: '/portfolio' },
    { name: 'Fee Payments', icon: CreditCard, path: '/payments' },
    { name: 'School Calendar', icon: CalendarDays, path: '/calendar' },
    { name: 'Change Password', icon: Lock, path: '/change-password' },
    { name: 'Support', icon: HelpCircle, path: '/help' },
  ];

  // Select the active menu based on the user's role
  const accountantMenu = [
    { name: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { name: 'Payments & Fees', icon: CreditCard, path: '/payments' },
    { name: 'Change Password', icon: Lock, path: '/change-password' },
    { name: 'Help', icon: HelpCircle, path: '/help' }
  ];
  const canSeeFinance = (userRole === 'ADMIN' && session?.user?.id === 'admin-1') || userRole === 'ACCOUNTANT' || (userRole === 'STAFF' && session?.user?.staffRole === 'ACCOUNTANT_TEACHER');
  const activeMenu = (userRole === 'STUDENT' ? studentMenu : userRole === 'PARENT' ? parentMenu : userRole === 'ACCOUNTANT' ? accountantMenu : staffMenu)
    .filter(item => item.path !== '/payments' || canSeeFinance || userRole === 'PARENT')
    .filter(item => !['/configuration', '/assessment-format'].includes(item.path) || (userRole === 'ADMIN' && session?.user?.id === 'admin-1'))
    .filter(item => item.path !== '/sms-notifications' || (userRole === 'ADMIN' && session?.user?.id === 'admin-1'))
    .filter(item => item.path !== '/email-center' || (userRole === 'ADMIN' && session?.user?.id === 'admin-1'));

  const roleLabel = session?.user?.staffRole === 'ACCOUNTANT_TEACHER' ? 'Accountant & Teacher'
    : userRole === 'STAFF' ? 'Staff' : userRole.charAt(0) + userRole.slice(1).toLowerCase();

  return (
    <aside className={`w-72 bg-white h-screen min-h-0 shrink-0 flex-col border-r border-slate-200/80 ${isMobile ? '' : 'hidden md:flex'}`}>
      <div className="flex shrink-0 items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <img src="/logo.jpg" alt="Ditmur Academy crest" className="h-full w-full scale-[1.85] object-contain" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-black uppercase tracking-tight text-brand-800">Ditmur <span className="text-gold-500">Academy</span></span>
          <span className="mt-0.5 block truncate text-[11px] font-bold text-slate-400">{roleLabel} workspace</span>
          <span aria-hidden="true" className="mt-1.5 block h-0.5 w-9 rounded-full bg-gold-400" />
        </span>
      </div>
      
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-4 custom-scrollbar">
        <GroupedMenu key={pathname} idPrefix="desktop-menu" items={activeMenu as MenuItem[]} pathname={pathname} />
      </div>

      <div className="shrink-0 border-t border-slate-100 px-5 py-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Cultivating Excellence &amp; Discipline</p>
      </div>
    </aside>
  );
}
