import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { auth } from '@/auth';

export const dynamic = 'force-dynamic';

// GET: Fetch questions from question bank
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const examType = searchParams.get('examType');
    const subject = searchParams.get('subject');
    const year = searchParams.get('year');
    const isActive = searchParams.get('isActive');
    const limit = searchParams.get('limit');

    const whereClause: any = {};
    if (examType) whereClause.examType = examType;
    if (subject) whereClause.subject = subject;
    if (year) whereClause.year = parseInt(year);
    if (isActive !== null) whereClause.isActive = isActive === 'true';

    const questions = await prisma.examQuestionBank.findMany({
      where: whereClause,
      orderBy: [
        { examType: 'asc' },
        { subject: 'asc' },
        { year: 'desc' },
        { questionNumber: 'asc' }
      ],
      take: limit ? parseInt(limit) : undefined
    });

    // Get available filters
    const examTypes = await prisma.examQuestionBank.findMany({
      select: { examType: true },
      distinct: ['examType']
    });

    const subjects = await prisma.examQuestionBank.findMany({
      where: examType ? { examType } : {},
      select: { subject: true },
      distinct: ['subject'],
      orderBy: { subject: 'asc' }
    });

    const years = await prisma.examQuestionBank.findMany({
      where: {
        ...(examType ? { examType } : {}),
        ...(subject ? { subject } : {}),
        year: { not: null }
      },
      select: { year: true },
      distinct: ['year'],
      orderBy: { year: 'desc' }
    });

    return NextResponse.json({ 
      success: true, 
      data: questions,
      filters: {
        examTypes: examTypes.map(e => e.examType),
        subjects: subjects.map(s => s.subject),
        years: years.map(y => y.year).filter(Boolean)
      },
      total: questions.length
    });
  } catch (error) {
    console.error('Fetch question bank error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch questions' }, { status: 500 });
  }
}

// POST: Add question to question bank
export async function POST(req: Request) {
  try {
    const session = await auth();
    if (!session?.user || (session.user.role !== 'ADMIN' && session.user.role !== 'STAFF')) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ success: false, error: 'Invalid question data', fields: { body: 'Question data is missing or invalid' } }, { status: 400 });
    }

    // Field-specific validation. examType + subject come from the page's
    // selectors; questionNumber is NOT sent by the Add Question form, so it
    // is optional here and auto-assigned below (the old code required it,
    // which made every manual save fail with "Missing required fields").
    const fields: Record<string, string> = {};
    const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

    const examType = textOf(body.examType).toUpperCase();
    if (!examType) fields.examType = 'Exam type is required';
    else if (!['JAMB', 'WAEC', 'NECO', 'INTERNAL'].includes(examType)) fields.examType = 'Exam type must be JAMB, WAEC, NECO or INTERNAL';

    const subject = textOf(body.subject);
    if (!subject) fields.subject = 'Subject is required';

    const requiredLabels: Array<[string, string]> = [
      ['text', 'Question text'],
      ['optionA', 'Option A'],
      ['optionB', 'Option B'],
      ['optionC', 'Option C'],
      ['optionD', 'Option D']
    ];
    for (const [key, label] of requiredLabels) {
      if (!textOf(body[key])) fields[key] = `${label} is required`;
    }

    const correctAnswer = textOf(body.correctAnswer).toUpperCase();
    if (!correctAnswer) fields.correctAnswer = 'Correct answer is required';
    else if (!/^[ABCD]$/.test(correctAnswer)) fields.correctAnswer = 'Correct answer must be A, B, C or D';

    // Year is optional: blank / null / undefined all mean "no year".
    let year: number | null = null;
    const rawYear = body.year;
    if (rawYear !== undefined && rawYear !== null && !(typeof rawYear === 'string' && rawYear.trim() === '')) {
      const parsedYear = typeof rawYear === 'number' ? rawYear : typeof rawYear === 'string' ? Number(rawYear.trim()) : NaN;
      if (!Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
        fields.year = 'Year must be a valid year (e.g. 2024) or left blank';
      } else {
        year = parsedYear;
      }
    }

    let difficulty = textOf(body.difficulty).toUpperCase() || 'MEDIUM';
    if (!['EASY', 'MEDIUM', 'HARD'].includes(difficulty)) {
      fields.difficulty = 'Difficulty must be Easy, Medium or Hard';
      difficulty = 'MEDIUM';
    }

    // questionNumber is optional (the form does not collect it). Clients that
    // do send one must send a positive whole number; otherwise we assign the
    // next number for this exam + subject below.
    let questionNumber: number | null = null;
    if (body.questionNumber !== undefined && body.questionNumber !== null && body.questionNumber !== '') {
      const parsedNumber = typeof body.questionNumber === 'number' ? body.questionNumber : Number(String(body.questionNumber).trim());
      if (!Number.isInteger(parsedNumber) || parsedNumber < 1) {
        fields.questionNumber = 'Question number must be a positive whole number';
      } else {
        questionNumber = parsedNumber;
      }
    }

    if (Object.keys(fields).length > 0) {
      return NextResponse.json({
        success: false,
        error: `Please fix the following: ${Object.values(fields).join('; ')}`,
        fields
      }, { status: 400 });
    }

    if (questionNumber === null) {
      const last = await prisma.examQuestionBank.findFirst({
        where: { examType, subject },
        orderBy: { questionNumber: 'desc' },
        select: { questionNumber: true }
      });
      questionNumber = (last?.questionNumber ?? 0) + 1;
    }

    const optionalText = (value: unknown) => {
      const trimmed = textOf(value);
      return trimmed ? trimmed : null;
    };

    const question = await prisma.examQuestionBank.create({
      data: {
        examType,
        subject,
        year,
        questionNumber,
        text: textOf(body.text),
        imageUrl: optionalText(body.imageUrl),
        optionA: textOf(body.optionA),
        optionB: textOf(body.optionB),
        optionC: textOf(body.optionC),
        optionD: textOf(body.optionD),
        correctAnswer,
        explanation: optionalText(body.explanation),
        topic: optionalText(body.topic),
        difficulty
      }
    });

    return NextResponse.json({ success: true, data: question }, { status: 201 });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') {
      return NextResponse.json({
        success: false,
        error: 'That question number is already used for this exam, subject and year. Leave the number blank and it will be assigned automatically.',
        fields: { questionNumber: 'Question number already exists for this exam, subject and year' }
      }, { status: 409 });
    }
    console.error('Add question error:', error);
    return NextResponse.json({ success: false, error: 'Failed to add question' }, { status: 500 });
  }
}

// PUT: Bulk import questions
export async function PUT(req: Request) {
  try {
    const session = await auth();
    if (!session?.user || (session.user.role !== 'ADMIN' && session.user.role !== 'STAFF')) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { questions } = await req.json();

    if (!questions || !Array.isArray(questions)) {
      return NextResponse.json({ success: false, error: 'Questions array required' }, { status: 400 });
    }

    // Normalize each row the same way POST does, drop rows that are missing
    // essentials (instead of failing the whole batch), and auto-number per
    // exam + subject group so numbers stay sequential within their group.
    const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
    const optionalText = (value: unknown) => {
      const trimmed = textOf(value);
      return trimmed ? trimmed : null;
    };
    const parseYear = (value: unknown): number | null => {
      if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return null;
      const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
      return Number.isInteger(parsed) && parsed >= 1900 && parsed <= 2100 ? parsed : null;
    };
    const parseDifficulty = (value: unknown) => {
      const upper = textOf(value).toUpperCase();
      return ['EASY', 'MEDIUM', 'HARD'].includes(upper) ? upper : 'MEDIUM';
    };

    const prepared = (questions as any[])
      .filter(q => q && typeof q === 'object')
      .map(q => {
        const examType = textOf(q.examType).toUpperCase();
        const subject = textOf(q.subject);
        const correctAnswer = textOf(q.correctAnswer).toUpperCase();
        const suppliedNumber = q.questionNumber !== undefined && q.questionNumber !== null && q.questionNumber !== ''
          ? Number(q.questionNumber)
          : NaN;
        return {
          examType,
          subject,
          year: parseYear(q.year),
          questionNumber: Number.isInteger(suppliedNumber) && suppliedNumber >= 1 ? suppliedNumber : null,
          text: textOf(q.text),
          imageUrl: optionalText(q.imageUrl),
          optionA: textOf(q.optionA),
          optionB: textOf(q.optionB),
          optionC: textOf(q.optionC),
          optionD: textOf(q.optionD),
          correctAnswer,
          explanation: optionalText(q.explanation),
          topic: optionalText(q.topic),
          difficulty: parseDifficulty(q.difficulty)
        };
      })
      .filter(q => q.examType && q.subject && q.text && q.optionA && q.optionB && q.optionC && q.optionD && /^[ABCD]$/.test(q.correctAnswer));

    // Next number per exam + subject matches how POST assigns numbers.
    const nextByGroup = new Map<string, number>();
    for (const q of prepared) {
      if (q.questionNumber !== null) continue;
      const key = `${q.examType}|${q.subject}`;
      if (!nextByGroup.has(key)) {
        const last = await prisma.examQuestionBank.findFirst({
          where: { examType: q.examType, subject: q.subject },
          orderBy: { questionNumber: 'desc' },
          select: { questionNumber: true }
        });
        nextByGroup.set(key, last?.questionNumber ?? 0);
      }
      const next = (nextByGroup.get(key) ?? 0) + 1;
      nextByGroup.set(key, next);
      q.questionNumber = next;
    }

    const result = await prisma.examQuestionBank.createMany({
      data: prepared.filter((q): q is typeof q & { questionNumber: number } => q.questionNumber !== null),
      skipDuplicates: true
    });

    return NextResponse.json({ success: true, count: result.count });
  } catch (error) {
    console.error('Bulk import error:', error);
    return NextResponse.json({ success: false, error: 'Failed to import questions' }, { status: 500 });
  }
}

// PATCH: Update question
export async function PATCH(req: Request) {
  try {
    const session = await auth();
    if (!session?.user || (session.user.role !== 'ADMIN' && session.user.role !== 'STAFF')) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { id, ...updateData } = await req.json();

    if (!id) {
      return NextResponse.json({ success: false, error: 'Question ID required' }, { status: 400 });
    }

    if (updateData.correctAnswer) {
      updateData.correctAnswer = String(updateData.correctAnswer).trim().toUpperCase();
    }
    if (updateData.year === '') updateData.year = null;
    else if (updateData.year !== undefined && updateData.year !== null) updateData.year = parseInt(updateData.year);
    if (updateData.difficulty) {
      updateData.difficulty = String(updateData.difficulty).trim().toUpperCase();
    }

    const question = await prisma.examQuestionBank.update({
      where: { id },
      data: updateData
    });

    return NextResponse.json({ success: true, data: question });
  } catch (error) {
    console.error('Update question error:', error);
    return NextResponse.json({ success: false, error: 'Failed to update question' }, { status: 500 });
  }
}

// DELETE: Delete question(s)
export async function DELETE(req: Request) {
  try {
    const session = await auth();
    if (!session?.user || session.user.role !== 'ADMIN') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const deleteAll = searchParams.get('deleteAll');
    const examType = searchParams.get('examType');
    const subject = searchParams.get('subject');

    if (deleteAll === 'true' && examType && subject) {
      // Delete all questions for a specific exam type and subject
      const result = await prisma.examQuestionBank.deleteMany({
        where: { examType, subject }
      });
      return NextResponse.json({ success: true, message: `Deleted ${result.count} questions` });
    }

    if (!id) {
      return NextResponse.json({ success: false, error: 'Question ID required' }, { status: 400 });
    }

    await prisma.examQuestionBank.delete({
      where: { id }
    });

    return NextResponse.json({ success: true, message: 'Question deleted' });
  } catch (error) {
    console.error('Delete question error:', error);
    return NextResponse.json({ success: false, error: 'Failed to delete question' }, { status: 500 });
  }
}
