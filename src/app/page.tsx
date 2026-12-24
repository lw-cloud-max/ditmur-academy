"use client";

import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { 
  ArrowRight, BookOpen, GraduationCap, ShieldCheck, Sparkles, Trophy,
  MapPin, Phone, Mail, ChevronRight, MessageCircle,
  Baby, Heart, Clock, CheckCircle2, Pencil,
  BookOpenCheck, Smile, ChevronLeft, Pause, Play, CalendarDays, Star, Quote, ClipboardCheck, UserCheck, MonitorPlay
} from 'lucide-react';

const HERO_SLIDES = [
  {
    title: 'Learning together',
    detail: 'A look inside our classrooms',
    href: '/programs/primary',
    mobile: '/images/landing/classroom-mobile.webp',
    desktop: '/images/landing/classroom-desktop.webp',
    alt: 'Ditmur Academy pupils learning together in a classroom'
  },
  {
    title: 'Discovering through science',
    detail: 'Explore our Secondary School',
    href: '/programs/secondary',
    mobile: '/images/secondary/chess-activity.webp',
    desktop: '/images/secondary/laboratory.webp',
    alt: 'Ditmur Academy learners exploring school activities'
  },
  {
    title: 'A warm start for little learners',
    detail: 'Explore our Early Years',
    href: '/programs/creche',
    mobile: '/images/creche/room-play-shelf.webp',
    desktop: '/images/creche/rest-space-wide.webp',
    alt: 'Colourful Early Years learning and rest space at Ditmur Academy'
  }
] as const;

const TICKER_TEXT = 'DITMUR ACADEMY  •  CULTIVATING EXCELLENCE AND DISCIPLINE  •  EARLY YEARS  •  PRIMARY  •  SECONDARY  •  EXPLORE OUR PROGRAMMES  •  ASK ABOUT ADMISSIONS  •  ';

type PublicStats = { students: number; staff: number; classes: number } | null;
type LandingEvent = { id: string; title: string; type?: string | null; description?: string | null; date: string };

const ADMISSION_STEPS = [
  { icon: MessageCircle, title: 'Make an enquiry', text: 'Send the online form or message us on WhatsApp — tell us a little about your child.' },
  { icon: ClipboardCheck, title: 'Entrance assessment', text: 'Your child takes a gentle, age-appropriate assessment so we can place them well.' },
  { icon: UserCheck, title: 'Meet the team', text: 'We chat with you and your child, answer your questions and share the next steps.' },
  { icon: GraduationCap, title: 'Enrol & resume', text: 'Complete enrolment, meet your child’s class teacher, and welcome to Ditmur.' }
];

const GALLERY = [
  { src: '/images/primary/classroom-lesson-wide.webp', alt: 'Primary pupils engaged in a classroom lesson at Ditmur Academy', label: 'Primary classroom', href: '/programs/primary' },
  { src: '/images/primary/group-activity.webp', alt: 'Primary pupils learning together in a group activity', label: 'Learning together', href: '/programs/primary' },
  { src: '/images/secondary/laboratory.webp', alt: 'Secondary students exploring science in the laboratory', label: 'Science laboratory', href: '/programs/secondary' },
  { src: '/images/secondary/class-discussion.webp', alt: 'Secondary students taking part in a class discussion', label: 'Class discussions', href: '/programs/secondary' },
  { src: '/images/creche/room-play-shelf.webp', alt: 'Colourful Early Years play and learning shelves', label: 'Early Years play space', href: '/programs/creche' },
  { src: '/images/primary/guided-reading.webp', alt: 'Guided reading session in Primary School', label: 'Guided reading', href: '/programs/primary' }
];

// TODO(owner): replace these placeholder testimonials with real parent quotes (and names/photos) when collected.
const TESTIMONIALS = [
  { quote: 'The teachers know my child by name, by strength and by dream. We always know exactly how she is doing — through the portal, at pickup, everywhere.', attribution: 'Parent of a Primary pupil' },
  { quote: 'Discipline here is calm and consistent, and the academics are serious. My son works harder and is prouder than he has ever been.', attribution: 'Parent of a Secondary student' },
  { quote: 'Our little one runs to school every morning. The care staff give our family complete peace of mind.', attribution: 'Early Years parent' }
];

/** Fades content up the first time it scrolls into view (motion-safe CSS). */
function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { threshold: 0.12 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} style={{ transitionDelay: `${delay}ms` }} className={`ditmur-reveal ${visible ? 'ditmur-reveal-visible' : ''} ${className}`}>
      {children}
    </div>
  );
}

export default function LandingPage() {
  const [activeSlide, setActiveSlide] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [tickerPaused, setTickerPaused] = useState(false);
  const [carouselHovered, setCarouselHovered] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [publicStats, setPublicStats] = useState<PublicStats>(null);
  const [statsFailed, setStatsFailed] = useState(false);
  const [events, setEvents] = useState<LandingEvent[]>([]);
  const [statsInView, setStatsInView] = useState(false);
  const [displayStats, setDisplayStats] = useState({ students: 0, staff: 0, classes: 0 });
  const statsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (carouselPaused || carouselHovered || reducedMotion) return;
    const timer = window.setInterval(() => setActiveSlide(index => (index + 1) % HERO_SLIDES.length), 7000);
    return () => window.clearInterval(timer);
  }, [carouselPaused, carouselHovered, reducedMotion]);

  useEffect(() => {
    // Have the next slide ready before its automatic transition.
    const next = HERO_SLIDES[(activeSlide + 1) % HERO_SLIDES.length];
    const nextPhoto = new window.Image();
    nextPhoto.src = window.matchMedia('(min-width: 1024px)').matches ? next.desktop : next.mobile;
  }, [activeSlide]);

  useEffect(() => {
    // Live numbers and calendar dates for the stats band and events section.
    const controller = new AbortController();
    fetch('/api/public-stats', { signal: controller.signal, cache: 'no-store' })
      .then(res => res.ok ? res.json() : null)
      .then(result => {
        if (result?.success) { setPublicStats(result.data); setStatsFailed(false); }
        else setStatsFailed(true);
      })
      .catch(() => setStatsFailed(true));
    fetch('/api/calendar', { signal: controller.signal, cache: 'no-store' })
      .then(res => res.ok ? res.json() : null)
      .then(result => { if (result?.success && Array.isArray(result.data)) setEvents(result.data); })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const band = statsRef.current;
    if (!band) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setStatsInView(true); observer.disconnect(); }
    }, { threshold: 0.3 });
    observer.observe(band);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!publicStats || !statsInView) return;
    let frame = 0;
    const started = performance.now();
    const duration = reducedMotion ? 0 : 1200;
    const tick = (now: number) => {
      const progress = duration === 0 ? 1 : Math.min((now - started) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayStats({
        students: Math.round(publicStats.students * eased),
        staff: Math.round(publicStats.staff * eased),
        classes: Math.round(publicStats.classes * eased)
      });
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [publicStats, statsInView, reducedMotion]);

  const changeSlide = (index: number) => setActiveSlide((index + HERO_SLIDES.length) % HERO_SLIDES.length);
  const slide = HERO_SLIDES[activeSlide];
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const upcomingEvents = events.filter(event => new Date(event.date) >= startOfToday).slice(0, 3);
  const yearsServing = Math.max(new Date().getFullYear() - 2014, 1);
  const statItems = publicStats ? [
    { value: displayStats.students.toLocaleString(), label: 'Active pupils' },
    { value: displayStats.staff.toLocaleString(), label: 'Dedicated teachers & staff' },
    { value: displayStats.classes.toLocaleString(), label: 'Classes across sections' }
  ] : statsFailed ? [
    { value: 'Our pupils', label: 'Active enrolments' },
    { value: 'Our teachers', label: 'Dedicated & qualified' },
    { value: 'Our classes', label: 'Across all sections' }
  ] : [
    { value: '—', label: 'Active pupils' },
    { value: '—', label: 'Dedicated teachers & staff' },
    { value: '—', label: 'Classes across sections' }
  ];
  return (
    <div className="min-h-screen bg-white font-sans selection:bg-[#0033A0] selection:text-white">
      <style>{`
        @keyframes ditmurTicker { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        @keyframes ditmurFade { from { opacity: 0; } to { opacity: 1; } }
        .ditmur-ticker-track { animation: ditmurTicker 32s linear infinite; }
        .ditmur-ticker:hover .ditmur-ticker-track { animation-play-state: paused !important; }
        .ditmur-slide { animation: ditmurFade .45s ease-out both; }
        html { scroll-behavior: smooth; }
        div[id], footer[id] { scroll-margin-top: 88px; }
        .ditmur-reveal { opacity: 0; transform: translateY(24px); transition: opacity .7s ease, transform .7s ease; }
        .ditmur-reveal-visible { opacity: 1; transform: none; }
        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior: auto; }
          .ditmur-reveal { opacity: 1 !important; transform: none !important; transition: none !important; }
        }
        @media (prefers-reduced-motion: reduce) {
          .ditmur-ticker { overflow-x: auto; }
          .ditmur-ticker-track, .ditmur-slide { animation: none !important; transform: none !important; }
        }
      `}</style>
      <div role="region" aria-label={TICKER_TEXT} className="ditmur-ticker relative z-[60] h-9 overflow-hidden bg-[#0A192F] text-[#FFD700] flex items-center">
        <div aria-hidden="true" className="ditmur-ticker-track flex w-max whitespace-nowrap text-[11px] sm:text-xs font-bold uppercase tracking-widest" style={{ animationPlayState: tickerPaused ? 'paused' : 'running' }}>
          <span className="shrink-0 px-4">{TICKER_TEXT}</span>
          <span className="shrink-0 px-4">{TICKER_TEXT}</span>
        </div>
        <button type="button" onClick={() => setTickerPaused(value => !value)}
          aria-label={tickerPaused ? 'Resume moving school information' : 'Pause moving school information'}
          aria-pressed={tickerPaused}
          className="absolute right-0 inset-y-0 px-3 bg-[#0A192F] text-[#FFD700] hover:bg-[#112240] focus-visible:outline-2 focus-visible:outline-[#FFD700]"
        >{tickerPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}</button>
      </div>

      {/* Top Bar */}
      <div className="bg-[#0A192F] text-white h-9 px-6 lg:px-12 text-sm hidden md:flex items-center">
        <div className="max-w-7xl mx-auto w-full flex justify-between items-center">
          <div className="flex items-center gap-6">
            <a href="mailto:ditmuracademy@gmail.com" className="flex items-center gap-2 hover:text-[#FFD700] transition-colors">
              <Mail className="w-3.5 h-3.5" />
              ditmuracademy@gmail.com
            </a>
            <a href="tel:+2348038164705" className="flex items-center gap-2 hover:text-[#FFD700] transition-colors">
              <Phone className="w-3.5 h-3.5" />
              08038164705
            </a>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/login" className="hover:text-[#FFD700] transition-colors">Student Portal</Link>
            <span className="text-slate-500">|</span>
            <Link href="/apply" className="hover:text-[#FFD700] transition-colors">Admissions</Link>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="sticky top-0 z-50 flex w-full items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur sm:gap-4 sm:px-6 lg:px-12" aria-label="Public site navigation">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center bg-white sm:h-14 sm:w-14">
            <img src="/logo.jpg" alt="Ditmur Academy crest" className="h-full w-full object-contain" />
          </div>
          <div className="min-w-0">
            <span className="block whitespace-nowrap font-serif text-base font-bold leading-tight tracking-tight text-[#0A192F] sm:text-xl">Ditmur Academy</span>
            <span className="block text-[9px] leading-tight text-slate-600 sm:text-[11px]">Cultivating Excellence and Discipline</span>
          </div>
        </div>
        <div className="hidden lg:flex items-center gap-5">
          <Link href="#about" className="text-slate-700 hover:text-[#0033A0] font-medium transition-colors">About</Link>
          <Link href="#programs" className="text-slate-700 hover:text-[#0033A0] font-medium transition-colors">Programs</Link>
          <Link href="#admissions" className="text-slate-700 hover:text-[#0033A0] font-medium transition-colors">Admissions</Link>
          <Link href="#events" className="text-slate-700 hover:text-[#0033A0] font-medium transition-colors">Events</Link>
          <Link href="#school-life" className="text-slate-700 hover:text-[#0033A0] font-medium transition-colors">School Life</Link>
          <Link href="#contact" className="text-slate-700 hover:text-[#0033A0] font-medium transition-colors">Contact</Link>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <Link href="/login" className="hidden sm:inline-flex rounded-full border border-slate-200 px-4 py-2.5 text-sm font-bold text-[#0A192F] shadow-sm transition-all hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#0033A0]">
            Portal Login
          </Link>
          <Link href="/apply" className="rounded-full bg-[#FFD700] px-3 py-2.5 text-xs font-black text-[#0A192F] shadow-md transition-all hover:bg-[#f2c800] focus-visible:outline-2 focus-visible:outline-[#0033A0] sm:px-5 sm:text-sm">
            <span className="sm:hidden">Admissions</span><span className="hidden sm:inline">Admissions Enquiry</span>
          </Link>
        </div>
      </nav>

      {/* Hero Section */}
      <div className="relative pt-14 pb-16 lg:pt-20 lg:pb-24 px-4 sm:px-6 lg:px-12 bg-gradient-to-br from-slate-50 to-blue-50 overflow-hidden">
        <div className="absolute top-0 right-0 w-[800px] h-[800px] bg-[#0033A0] rounded-full blur-[150px] opacity-5 -mr-64 -mt-64"></div>
        <div className="absolute bottom-0 left-0 w-[600px] h-[600px] bg-[#FFD700] rounded-full blur-[150px] opacity-5 -ml-64 -mb-64"></div>
        
        <div className="max-w-7xl mx-auto relative z-10 grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-10 items-center min-w-0">
          <div className="min-w-0 lg:col-start-1 lg:row-start-1">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0033A0]/10 border border-[#0033A0]/20 text-[#0033A0] text-xs font-bold uppercase tracking-wider mb-4">
              <Sparkles className="w-4 h-4 text-[#FFD700]" /> Explore admission options
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl xl:text-[4rem] font-black text-[#0A192F] leading-[1.08] mb-4 tracking-tight">
              Cultivating <span className="relative whitespace-nowrap text-[#0033A0]">Excellence<span aria-hidden="true" className="absolute -bottom-1 left-0 h-2 w-full rounded-full bg-[#FFD700]" /></span> <br/>& Discipline.
            </h1>
            <p className="text-base sm:text-lg text-slate-600 mb-6 max-w-lg leading-relaxed">
              From Early Years through secondary school, Ditmur Academy provides a caring education that builds strong foundations, nurtures creativity, and prepares your child for a successful future.
            </p>
            <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-3 sm:gap-4">
              <Link href="/apply" className="min-w-0 w-full sm:w-auto lg:w-full xl:w-auto px-5 sm:px-6 py-3.5 bg-[#0033A0] hover:bg-[#002277] text-white rounded-xl font-black text-base sm:text-lg transition-all shadow-lg hover:shadow-xl flex items-center justify-center gap-2 text-center hover:-translate-y-1">
                Contact Admissions <ArrowRight className="w-5 h-5" />
              </Link>
              <Link href="/login" className="min-w-0 w-full sm:w-auto lg:w-full xl:w-auto px-5 sm:px-6 py-3.5 bg-white hover:bg-slate-50 text-[#0A192F] border border-slate-200 rounded-xl font-bold text-base sm:text-lg transition-all flex items-center justify-center gap-2 text-center shadow-sm">
                Student & Parent Portal
              </Link>
            </div>
            <ul aria-label="School credentials" className="mt-5 grid grid-cols-2 gap-2 text-[11px] font-semibold text-[#0A192F] sm:flex sm:flex-wrap sm:text-xs">
              <li className="flex min-w-0 items-center gap-1.5 rounded-lg border border-blue-200 bg-white/90 px-2.5 py-2"><CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-[#0033A0]" /><span>Government-approved</span></li>
              <li className="flex min-w-0 items-center gap-1.5 rounded-lg border border-blue-200 bg-white/90 px-2.5 py-2"><CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-[#0033A0]" /><span>BECE centre</span></li>
              <li className="flex min-w-0 items-center gap-1.5 rounded-lg border border-blue-200 bg-white/90 px-2.5 py-2"><CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-[#0033A0]" /><span>WAEC centre</span></li>
              <li className="flex min-w-0 items-center gap-1.5 rounded-lg border border-blue-200 bg-white/90 px-2.5 py-2"><CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-[#0033A0]" /><span>Since 2014</span></li>
            </ul>
          </div>

          <div className="relative min-w-0 mt-4 lg:mt-0 lg:col-start-2 lg:row-start-1 lg:row-span-2"
            onMouseEnter={() => setCarouselHovered(true)} onMouseLeave={() => setCarouselHovered(false)}>
            <div aria-hidden="true" className="absolute -inset-3 bg-gradient-to-br from-[#0033A0]/15 to-[#FFD700]/20 rounded-[36px] rotate-2"></div>
            <figure className="relative overflow-hidden rounded-[28px] border-4 border-white bg-[#0A192F] shadow-2xl">
              <div className="relative h-[430px] sm:h-[520px] lg:h-[450px]" role="group" aria-roledescription="carousel" aria-label="Life at Ditmur Academy" aria-live="off">
                <picture key={activeSlide} className="ditmur-slide absolute inset-0 block">
                  <source media="(min-width: 1024px)" srcSet={slide.desktop} type="image/webp" />
                  <img src={slide.mobile} alt={slide.alt} loading={activeSlide === 0 ? 'eager' : 'lazy'}
                    className="absolute inset-0 w-full h-full object-cover object-center" />
                </picture>
                <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#0A192F]/90 to-transparent"></div>
                <div className="absolute bottom-5 left-5 right-5 text-white drop-shadow-md">
                  <p className="text-xl sm:text-2xl font-black">{slide.title}</p>
                  <Link href={slide.href} className="mt-1 inline-flex items-center gap-2 text-sm font-semibold text-white/95 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-white">
                    {slide.detail} <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
                <Link href="/apply" className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-[#FFD700] px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-[#0A192F] shadow-md transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-white">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Admissions Open
                </Link>
                <div className="absolute right-3 top-3 flex gap-2">
                  <button type="button" onClick={() => changeSlide(activeSlide - 1)} aria-label="Previous school photo"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0A192F]/75 text-white backdrop-blur-sm hover:bg-[#0033A0] focus-visible:outline-2 focus-visible:outline-white">
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button type="button" onClick={() => changeSlide(activeSlide + 1)} aria-label="Next school photo"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0A192F]/75 text-white backdrop-blur-sm hover:bg-[#0033A0] focus-visible:outline-2 focus-visible:outline-white">
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <figcaption className="sr-only">{slide.title}. {slide.detail}.</figcaption>
              <div className="flex items-center justify-between gap-3 px-4 py-3 bg-white text-slate-700">
                <div className="flex gap-2" role="group" aria-label="Choose a school photo">
                  {HERO_SLIDES.map((item, index) => (
                    <button key={item.title} type="button" onClick={() => changeSlide(index)}
                      aria-label={`Show photo: ${item.title}`} aria-current={index === activeSlide ? 'true' : undefined}
                      className={`h-3 rounded-full transition-all focus-visible:outline-2 focus-visible:outline-[#0033A0] ${index === activeSlide ? 'w-8 bg-[#0033A0]' : 'w-3 bg-slate-300 hover:bg-slate-500'}`} />
                  ))}
                </div>
                <button type="button" disabled={reducedMotion} onClick={() => setCarouselPaused(value => !value)}
                  aria-label={reducedMotion ? 'Automatic slideshow disabled by motion settings' : carouselPaused ? 'Resume automatic slideshow' : 'Pause automatic slideshow'}
                  aria-pressed={carouselPaused}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-[#0033A0] hover:bg-blue-50 disabled:text-slate-400 focus-visible:outline-2 focus-visible:outline-[#0033A0]">
                  {carouselPaused || reducedMotion ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                  <span>{reducedMotion ? 'Motion off' : carouselPaused ? 'Play' : 'Pause'}</span>
                </button>
              </div>
            </figure>
          </div>

          {/* Programme strengths, not unverified enrolment or exam statistics */}
          <div className="grid grid-cols-3 gap-2 sm:gap-4 pt-6 border-t border-slate-200 lg:col-start-1 lg:row-start-2 w-full min-w-0">
            <div className="rounded-xl border border-pink-100 bg-pink-50 p-3 sm:p-4 min-w-0">
              <p className="text-base sm:text-xl font-black text-pink-700">Care</p>
              <p className="text-[11px] sm:text-sm text-slate-600 font-medium leading-tight mt-1">Early Years</p>
            </div>
            <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 sm:p-4 min-w-0">
              <p className="text-base sm:text-xl font-black text-[#0033A0]">Curiosity</p>
              <p className="text-[11px] sm:text-sm text-slate-600 font-medium leading-tight mt-1">Primary School</p>
            </div>
            <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 sm:p-4 min-w-0">
              <p className="text-base sm:text-xl font-black text-emerald-700">Confidence</p>
              <p className="text-[11px] sm:text-sm text-slate-600 font-medium leading-tight mt-1">Secondary School</p>
            </div>
          </div>
        </div>
      </div>

      {/* Live school numbers */}
      <div ref={statsRef} className="relative overflow-hidden bg-gradient-to-r from-[#0A192F] via-[#002277] to-[#0033A0] px-6 py-12 lg:px-12">
        <div aria-hidden="true" className="absolute -left-20 -top-24 h-64 w-64 rounded-full bg-[#FFD700] opacity-10 blur-3xl" />
        <div aria-hidden="true" className="absolute -right-16 -bottom-28 h-64 w-64 rounded-full bg-[#FFD700] opacity-10 blur-3xl" />
        <div className="relative z-10 mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-10 text-center lg:grid-cols-4">
          {statItems.concat({ value: `${yearsServing}+`, label: 'Years serving families' }).map(stat => (
            <div key={stat.label}>
              <p className={`font-black tracking-tight text-white ${publicStats || !statsFailed ? 'text-4xl lg:text-5xl' : 'text-2xl lg:text-3xl'}`}>{stat.value}</p>
              <span aria-hidden="true" className="mx-auto mt-3 block h-1 w-10 rounded-full bg-[#FFD700]" />
              <p className="mt-3 text-sm font-semibold text-blue-200">{stat.label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Programs Section */}
      <div id="programs" className="py-24 px-6 lg:px-12 bg-white">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0033A0]/10 text-[#0033A0] text-xs font-bold uppercase tracking-wider mb-4">
              Our Programs
            </div>
            <h2 className="text-4xl lg:text-5xl font-black text-[#0A192F] mb-4">School Programs</h2>
            <p className="text-slate-600 max-w-2xl mx-auto text-lg">Comprehensive education from early childhood to secondary school.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {/* Crèche */}
            <div className="bg-gradient-to-br from-pink-50 to-rose-50 p-8 rounded-2xl border border-pink-100 hover:shadow-xl transition-all duration-300 group">
              <div className="w-16 h-16 bg-pink-100 text-pink-600 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <Baby className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-black text-slate-900 mb-3">Early Years</h3>
              <p className="text-slate-600 leading-relaxed mb-4">
                A safe, nurturing environment for your little ones. We focus on early childhood development through play-based learning, creativity, and social skills.
              </p>
              <ul className="space-y-2 mb-6">
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-pink-500" />
                  Ages 3 months to 5 years
                </li>
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-pink-500" />
                  Play-based learning
                </li>
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-pink-500" />
                  Safe & nurturing environment
                </li>
              </ul>
              <Link href="/programs/creche" className="text-pink-600 font-bold text-sm flex items-center gap-1 hover:gap-2 transition-all">
                See More <ChevronRight className="w-4 h-4" />
              </Link>
            </div>

            {/* Primary */}
            <div className="bg-gradient-to-br from-blue-50 to-indigo-50 p-8 rounded-2xl border border-blue-100 hover:shadow-xl transition-all duration-300 group">
              <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <BookOpen className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-black text-slate-900 mb-3">Primary School</h3>
              <p className="text-slate-600 leading-relaxed mb-4">
                Building strong academic foundations with a balanced curriculum that develops critical thinking, creativity, and character.
              </p>
              <ul className="space-y-2 mb-6">
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-blue-500" />
                  Ages 6-10 years
                </li>
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-blue-500" />
                  Strong academic foundation
                </li>
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-blue-500" />
                  Extracurricular activities
                </li>
              </ul>
              <Link href="/programs/primary" className="text-blue-600 font-bold text-sm flex items-center gap-1 hover:gap-2 transition-all">
                See More <ChevronRight className="w-4 h-4" />
              </Link>
            </div>

            {/* Secondary */}
            <div className="bg-gradient-to-br from-emerald-50 to-teal-50 p-8 rounded-2xl border border-emerald-100 hover:shadow-xl transition-all duration-300 group">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                <GraduationCap className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-black text-slate-900 mb-3">Secondary School</h3>
              <p className="text-slate-600 leading-relaxed mb-4">
                Preparing students for WAEC, NECO, and JAMB with rigorous academics, leadership development, and career guidance.
              </p>
              <ul className="space-y-2 mb-6">
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Ages 11-17 years
                </li>
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  WAEC/NECO/JAMB preparation
                </li>
                <li className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Leadership & career guidance
                </li>
              </ul>
              <Link href="/programs/secondary" className="text-emerald-600 font-bold text-sm flex items-center gap-1 hover:gap-2 transition-all">
                See More <ChevronRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Apply for Admission CTA */}
      <div id="admissions" className="py-20 px-6 lg:px-12 bg-gradient-to-r from-[#0A192F] to-[#002277] relative overflow-hidden">
        <div className="absolute top-0 right-0 w-[400px] h-[400px] bg-[#FFD700] rounded-full blur-[150px] opacity-10 -mr-20 -mt-20"></div>
        <div className="max-w-7xl mx-auto relative z-10 text-center">
          <h2 className="text-4xl lg:text-5xl font-black text-white mb-6">Ask About Admissions</h2>
          <p className="text-xl text-blue-200 mb-4">Contact our team for current admission information</p>
          <p className="text-blue-300 max-w-2xl mx-auto mb-10 leading-relaxed">
            Give your child the best start in life. At Ditmur Academy, we don&apos;t just teach—we inspire, nurture, and prepare 
            young minds for a bright future. Join our family today!
          </p>
          <div className="mx-auto mb-12 grid max-w-6xl grid-cols-1 gap-4 text-left sm:grid-cols-2 lg:grid-cols-4">
            {ADMISSION_STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <div key={step.title} className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm transition-colors hover:border-[#FFD700]/40">
                  <span aria-hidden="true" className="absolute right-4 top-3 text-4xl font-black text-white/10">{index + 1}</span>
                  <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-[#FFD700] text-[#0A192F]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mb-2 font-bold text-white">{step.title}</h3>
                  <p className="text-sm leading-relaxed text-blue-200">{step.text}</p>
                </div>
              );
            })}
          </div>
          <Link href="/apply" className="inline-flex items-center gap-2 px-10 py-5 bg-[#FFD700] hover:bg-[#e6c200] text-slate-900 rounded-xl font-black text-lg transition-all shadow-lg hover:shadow-xl hover:-translate-y-1">
            Ask About Admissions <ArrowRight className="w-5 h-5" />
          </Link>
        </div>
      </div>

      {/* About Section */}
      <div id="about" className="py-24 px-6 lg:px-12 bg-white">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0033A0]/10 text-[#0033A0] text-xs font-bold uppercase tracking-wider mb-6">
              About Ditmur Academy
            </div>
            <h2 className="text-4xl lg:text-5xl font-black text-[#0A192F] mb-6 leading-tight">
              Nurturing Young Minds Since 2014
            </h2>
            <p className="text-slate-600 mb-6 leading-relaxed">
              Ditmur Academy was established to provide quality education for children from Early Years through secondary school. 
              We are committed to nurturing well-rounded individuals who excel academically, morally, and socially.
            </p>
            <p className="text-slate-600 mb-8 leading-relaxed">
              Across our Early Years, primary and secondary programmes, we aim to create a welcoming environment where
              every child can discover their potential and thrive.
            </p>
            <div className="grid grid-cols-2 gap-4 mb-8">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-100 rounded-lg flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                </div>
                <span className="font-medium text-slate-700">Safe Environment</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-blue-600" />
                </div>
                <span className="font-medium text-slate-700">Qualified Teachers</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-purple-600" />
                </div>
                <span className="font-medium text-slate-700">Modern Facilities</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-orange-100 rounded-lg flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-orange-600" />
                </div>
                <span className="font-medium text-slate-700">Holistic Development</span>
              </div>
            </div>
            <Link href="#contact" className="inline-flex items-center gap-2 px-8 py-4 bg-[#0033A0] hover:bg-[#002277] text-white rounded-xl font-bold transition-all shadow-lg hover:shadow-xl">
              Contact Us <ArrowRight className="w-5 h-5" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-6">
            <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 hover:shadow-lg transition-shadow">
              <div className="w-14 h-14 bg-pink-100 text-pink-600 rounded-xl flex items-center justify-center mb-4">
                <Smile className="w-7 h-7" />
              </div>
              <h3 className="font-bold text-slate-900 mb-2">Happy Children</h3>
              <p className="text-sm text-slate-600">A joyful learning environment where children feel safe and valued.</p>
            </div>
            <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 hover:shadow-lg transition-shadow">
              <div className="w-14 h-14 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center mb-4">
                <BookOpenCheck className="w-7 h-7" />
              </div>
              <h3 className="font-bold text-slate-900 mb-2">Strong Foundation</h3>
              <p className="text-sm text-slate-600">Building essential skills for lifelong learning and success.</p>
            </div>
            <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 hover:shadow-lg transition-shadow">
              <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-xl flex items-center justify-center mb-4">
                <Pencil className="w-7 h-7" />
              </div>
              <h3 className="font-bold text-slate-900 mb-2">Creative Learning</h3>
              <p className="text-sm text-slate-600">Encouraging creativity through arts, music, and hands-on activities.</p>
            </div>
            <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 hover:shadow-lg transition-shadow">
              <div className="w-14 h-14 bg-orange-100 text-orange-600 rounded-xl flex items-center justify-center mb-4">
                <Heart className="w-7 h-7" />
              </div>
              <h3 className="font-bold text-slate-900 mb-2">Caring Staff</h3>
              <p className="text-sm text-slate-600">Dedicated teachers who genuinely care about each child&apos;s growth.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Why Choose Us */}
      <div id="school-life" className="py-24 px-6 lg:px-12 bg-slate-50">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-4xl lg:text-5xl font-black text-[#0A192F] mb-4">Why Choose Ditmur Academy?</h2>
            <p className="text-slate-600 max-w-2xl mx-auto text-lg">We provide a holistic education that develops the whole child.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-300">
              <div className="w-14 h-14 bg-blue-50 text-[#0033A0] rounded-2xl flex items-center justify-center mb-6">
                <BookOpen className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-3">Strong Academics</h3>
              <p className="text-slate-600 leading-relaxed">Our curriculum meets national standards while incorporating best practices to ensure academic excellence at every level.</p>
            </div>
            
            <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-300">
              <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mb-6">
                <Trophy className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-3">Character Building</h3>
              <p className="text-slate-600 leading-relaxed">We instill strong values, discipline, and leadership qualities that prepare children for life beyond school.</p>
            </div>

            <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-300">
              <div className="w-14 h-14 bg-purple-50 text-purple-600 rounded-2xl flex items-center justify-center mb-6">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-3">Safe & Secure</h3>
              <p className="text-slate-600 leading-relaxed">Your child&apos;s safety is our priority. We maintain a secure, clean, and welcoming environment for all students.</p>
            </div>

            <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm hover:shadow-xl transition-all duration-300">
              <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mb-6">
                <MonitorPlay className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-3">Modern Digital Learning</h3>
              <p className="text-slate-600 leading-relaxed">CBT examinations, an AI study tutor and a parent portal keep families connected to learning — in school and at home.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Upcoming events — live from the school calendar */}
      <div id="events" className="py-24 px-6 lg:px-12 bg-white">
        <div className="max-w-7xl mx-auto">
          <Reveal className="text-center mb-12">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0033A0]/10 text-[#0033A0] text-xs font-bold uppercase tracking-wider mb-4">
              <CalendarDays className="w-4 h-4 text-[#FFD700]" /> Upcoming at Ditmur
            </div>
            <h2 className="text-4xl lg:text-5xl font-black text-[#0A192F] mb-4">School Events & Dates</h2>
            <p className="text-slate-600 max-w-2xl mx-auto text-lg">The next dates on our school calendar — published live by the school office.</p>
          </Reveal>
          {upcomingEvents.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {upcomingEvents.map(event => (
                <article key={event.id} className="flex gap-4 rounded-3xl border border-slate-200 bg-slate-50/70 p-6 transition-shadow hover:shadow-lg">
                  <span className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-[#0033A0] text-white shadow-md">
                    <span className="text-[10px] font-black uppercase tracking-widest text-[#FFD700]">{new Date(event.date).toLocaleDateString(undefined, { month: 'short' })}</span>
                    <span className="text-2xl font-black leading-none">{new Date(event.date).getDate()}</span>
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-bold text-slate-900">{event.title}</h3>
                    {event.type && <p className="mt-1 text-[10px] font-black uppercase tracking-wider text-[#0033A0]">{event.type}</p>}
                    {event.description && <p className="mt-2 text-sm text-slate-600 line-clamp-3">{event.description}</p>}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Reveal className="mx-auto max-w-3xl rounded-3xl border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-8 text-center">
              <CalendarDays className="mx-auto h-10 w-10 text-[#0033A0]" aria-hidden="true" />
              <h3 className="mt-4 text-xl font-black text-[#0A192F]">Admissions are open for the new session</h3>
              <p className="mx-auto mt-2 max-w-xl text-slate-600">New calendar dates are published through the session. Ask our admissions team what is coming up — and how your child can join us.</p>
              <Link href="/apply" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#FFD700] px-6 py-3 font-black text-[#0A192F] shadow-md transition-all hover:-translate-y-0.5 hover:bg-[#e6c200] focus-visible:outline-2 focus-visible:outline-[#0033A0]">
                Ask about admissions <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Reveal>
          )}
        </div>
      </div>

      {/* Gallery */}
      <div id="gallery" className="py-24 px-6 lg:px-12 bg-slate-50">
        <div className="max-w-7xl mx-auto">
          <Reveal className="text-center mb-12">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0033A0]/10 text-[#0033A0] text-xs font-bold uppercase tracking-wider mb-4">
              Life at Ditmur
            </div>
            <h2 className="text-4xl lg:text-5xl font-black text-[#0A192F] mb-4">Moments from School</h2>
            <p className="text-slate-600 max-w-2xl mx-auto text-lg">Real classrooms, real curiosity — a glimpse inside our Early Years, Primary and Secondary sections.</p>
          </Reveal>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {GALLERY.map(item => (
              <Link key={item.src} href={item.href} className="group relative block overflow-hidden rounded-3xl shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0033A0]">
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#0A192F]">
                  <img src={item.src} alt={item.alt} loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
                </div>
                <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#0A192F]/85 to-transparent" />
                <span className="absolute bottom-4 left-4 font-bold text-white drop-shadow">{item.label}</span>
                <span className="absolute bottom-4 right-4 inline-flex items-center gap-1 text-sm font-bold text-[#FFD700] opacity-0 transition-opacity group-hover:opacity-100">
                  Explore <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Testimonials */}
      <div className="py-24 px-6 lg:px-12 bg-white">
        <div className="max-w-7xl mx-auto">
          <Reveal className="text-center mb-12">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#0033A0]/10 text-[#0033A0] text-xs font-bold uppercase tracking-wider mb-4">
              Parent Voices
            </div>
            <h2 className="text-4xl lg:text-5xl font-black text-[#0A192F] mb-4">What Our Families Say</h2>
            <p className="text-slate-600 max-w-2xl mx-auto text-lg">The Ditmur family in their own words.</p>
          </Reveal>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {TESTIMONIALS.map(item => (
              <figure key={item.attribution} className="flex flex-col rounded-3xl border border-slate-200 bg-slate-50/70 p-8 shadow-sm transition-shadow hover:shadow-lg">
                <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FFD700]/20 text-[#b89100]">
                  <Quote className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="mb-3 flex gap-1" aria-label="Rated 5 out of 5">
                  {[1, 2, 3, 4, 5].map(star => (
                    <Star key={star} className="h-4 w-4 fill-[#FFD700] text-[#FFD700]" aria-hidden="true" />
                  ))}
                </span>
                <blockquote className="flex-1 leading-relaxed text-slate-700">“{item.quote}”</blockquote>
                <figcaption className="mt-5 border-t border-slate-200 pt-4">
                  <span className="block font-bold text-[#0A192F]">{item.attribution}</span>
                  <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400">Ditmur Academy family</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>

      {/* CTA Section */}
      <div className="py-20 px-6 bg-[#0A192F] relative overflow-hidden">
        <div className="absolute top-0 left-0 w-[400px] h-[400px] bg-[#0033A0] rounded-full blur-[150px] opacity-30 -ml-20 -mt-20"></div>
        <div className="absolute bottom-0 right-0 w-[300px] h-[300px] bg-[#FFD700] rounded-full blur-[150px] opacity-10 -mr-20 -mb-20"></div>
        <div className="max-w-4xl mx-auto text-center relative z-10">
          <h2 className="text-4xl lg:text-5xl font-black text-white mb-6">Give Your Child the Best Start</h2>
          <p className="text-blue-200 mb-10 max-w-xl mx-auto text-lg">Join the Ditmur Academy family today and watch your child flourish in a nurturing, excellence-driven environment.</p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link href="/apply" className="inline-flex items-center gap-2 px-10 py-5 bg-[#FFD700] hover:bg-[#e6c200] text-slate-900 rounded-xl font-black text-lg transition-all shadow-lg hover:shadow-xl hover:-translate-y-1">
              Enquire About Admissions <ArrowRight className="w-5 h-5" />
            </Link>
            <Link href="/login" className="inline-flex items-center gap-2 px-10 py-5 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl font-bold text-lg transition-all">
              Access Portal
            </Link>
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer id="contact" className="bg-[#0A192F] text-white pt-20 pb-8 px-6 lg:px-12 border-t border-white/10">
        <div className="max-w-7xl mx-auto">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-16">
            <div>
              <div className="flex items-center gap-3 mb-6">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/20 bg-white shadow-sm">
                  <img src="/logo.jpg" alt="Ditmur Academy crest" className="h-full w-full scale-[1.85] object-contain" />
                </div>
                <div>
                  <span className="font-serif font-black text-white text-lg tracking-widest uppercase">Ditmur</span>
                  <span className="block font-serif font-bold text-[#FFD700] text-xs tracking-[0.3em] uppercase">Academy</span>
                </div>
              </div>
              <p className="text-blue-300 text-sm leading-relaxed mb-6">
                Nurturing Future Leaders. Providing quality Early Years, primary, and secondary education in a safe and caring environment.
              </p>
              <div className="flex gap-4">
                {['Facebook', 'Twitter', 'Instagram', 'WhatsApp'].map((social, i) => (
                  <a key={i} href={social === 'WhatsApp' ? 'https://wa.me/2349018009872' : '#'}
                    target={social === 'WhatsApp' ? '_blank' : undefined}
                    rel={social === 'WhatsApp' ? 'noopener noreferrer' : undefined}
                    aria-label={social === 'WhatsApp' ? 'WhatsApp Ditmur Academy at 09018009872' : social}
                    className="w-10 h-10 bg-white/10 rounded-lg flex items-center justify-center hover:bg-[#FFD700] hover:text-[#0A192F] transition-all text-sm font-bold">
                    {social[0]}
                  </a>
                ))}
              </div>
            </div>
            
            <div>
              <h3 className="font-bold text-lg mb-6">Quick Links</h3>
              <ul className="space-y-3">
                {[['About Us', '#about'], ['Programs', '#programs'], ['Admissions', '#admissions'], ['School Life', '#school-life'], ['Events', '#events'], ['Contact', '#contact']].map(([link, href]) => (
                  <li key={link}>
                    <a href={href} className="text-blue-300 hover:text-[#FFD700] transition-colors text-sm">{link}</a>
                  </li>
                ))}
              </ul>
            </div>
            
            <div>
              <h3 className="font-bold text-lg mb-6">Programs</h3>
              <ul className="space-y-3">
                {[['Early Years', '/programs/creche'], ['Primary School', '/programs/primary'], ['Secondary School', '/programs/secondary'], ['After School Care', '#admissions'], ['Holiday Programs', '#admissions']].map(([link, href]) => (
                  <li key={link}>
                    <a href={href} className="text-blue-300 hover:text-[#FFD700] transition-colors text-sm">{link}</a>
                  </li>
                ))}
              </ul>
            </div>
            
            <div>
              <h3 className="font-bold text-lg mb-6">Contact Us</h3>
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-[#FFD700] mt-0.5 shrink-0" />
                  <p className="text-blue-300 text-sm">11, Adeshina Close Off Pipeline, Ishasi Akute, Ogun State</p>
                </div>
                <div className="flex items-center gap-3">
                  <a href="tel:+2348038164705" aria-label="Call Ditmur Academy at 08038164705" className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-[#FFD700]">
                    <Phone className="w-5 h-5 text-[#FFD700]" aria-hidden="true" />
                  </a>
                  <div className="flex flex-col text-blue-300 text-sm">
                    <a href="tel:+2348038164705" className="hover:text-white hover:underline">08038164705</a>
                    <a href="tel:+2349069937111" className="hover:text-white hover:underline">09069937111</a>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <MessageCircle className="w-5 h-5 shrink-0 text-[#FFD700]" aria-hidden="true" />
                  <a href="https://wa.me/2349018009872" target="_blank" rel="noopener noreferrer" className="text-blue-300 text-sm hover:text-white hover:underline">WhatsApp: 09018009872</a>
                </div>
                <div className="flex items-center gap-3">
                  <Mail className="w-5 h-5 text-[#FFD700] shrink-0" />
                  <p className="text-blue-300 text-sm">ditmuracademy@gmail.com</p>
                </div>
                <div className="flex items-center gap-3">
                  <Clock className="w-5 h-5 text-[#FFD700] shrink-0" />
                  <p className="text-blue-300 text-sm">Mon - Fri: 7:30 AM - 3:30 PM</p>
                </div>
              </div>
            </div>
          </div>
          
          <div className="border-t border-white/10 pt-8 flex flex-col md:flex-row justify-between items-center gap-4">
            <p className="text-blue-400 text-sm">
              © {new Date().getFullYear()} Ditmur Academy. All rights reserved.
            </p>
            <div className="flex gap-6">
              <Link href="/terms" className="text-blue-400 hover:text-[#FFD700] text-sm transition-colors">Terms of Service</Link>
              <Link href="/privacy" className="text-blue-400 hover:text-[#FFD700] text-sm transition-colors">Privacy Policy</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
