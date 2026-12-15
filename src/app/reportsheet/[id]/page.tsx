"use client";
import { useParams, useSearchParams } from 'next/navigation';
import ReportSheet from '@/components/ReportSheet';

export default function ReportSheetPage() {
  const params = useParams();
  const search = useSearchParams();
  const studentId = decodeURIComponent(params.id as string);
  const classId = search.get('classId');
  const term = search.get('term') || 'latest-approved';
  return <ReportSheet key={JSON.stringify([studentId, classId, term])} studentId={studentId} classId={classId} term={term} />;
}
