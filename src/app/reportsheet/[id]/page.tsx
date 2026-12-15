"use client";
import { useParams, useSearchParams } from 'next/navigation';
import ReportSheet from '@/components/ReportSheet';

export default function ReportSheetPage() {
  const params = useParams();
  const search = useSearchParams();
  const studentId = decodeURIComponent(params.id as string);
  // Links built from students without a class encode the literal string "null";
  // treat it as absent so the API resolves the class from the student instead.
  const rawClassId = search.get('classId');
  const classId = rawClassId && rawClassId !== 'null' ? rawClassId : null;
  const term = search.get('term') || 'latest-approved';
  return <ReportSheet key={JSON.stringify([studentId, classId, term])} studentId={studentId} classId={classId} term={term} />;
}
