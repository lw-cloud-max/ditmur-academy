/** Presentation only. Attendance records remain one status per school day. */
export function attendanceSessions(days: number): number {
  return days * 2;
}

/** Apply the agreed date only to First Term of the 2026-2027 session. */
export function reportResumptionDate(term: string): string {
  return /^First Term\s+2026[-/–]2027$/i.test(term.trim()) ? 'January 11, 2027' : '2026-01-04';
}

/** Overall report grade uses the cognitive rating scale printed on the report. */
export function finalGrade(average: number): string {
  if (average >= 75) return 'A';
  if (average >= 65) return 'B';
  if (average >= 55) return 'C';
  if (average >= 45) return 'D';
  if (average >= 40) return 'E';
  return 'F';
}

/** Template comments are based only on the recorded overall average. */
export function reportComments(average: number, subjectsTaken: number): { teacher: string; head: string } {
  if (subjectsTaken <= 0 || !Number.isFinite(average)) return {
    teacher: 'No graded subjects are available yet.', head: 'Results are not available yet.'
  };
  switch (finalGrade(average)) {
    case 'A': return { teacher: 'Excellent work. Keep it up.', head: 'An excellent result. Keep striving for success.' };
    case 'B': return { teacher: 'Very good work. Keep striving to improve.', head: 'A very good result. Keep up the effort.' };
    case 'C': return { teacher: 'Good work. Continue practising to improve.', head: 'A good result. Keep working towards improvement.' };
    case 'D': return { teacher: 'A fair effort. More practice will help you improve.', head: 'A fair result. Continued effort is encouraged.' };
    case 'E': return { teacher: 'Keep working and seek help where needed.', head: 'More effort and support are encouraged.' };
    default: return { teacher: 'More practice and support are needed. Keep trying.', head: 'Further effort and support are needed for improvement.' };
  }
}
