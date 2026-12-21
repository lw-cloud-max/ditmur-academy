import { NextResponse } from 'next/server';
import { createOpenAIClient, getAIModel, isAIConfigured } from '@/lib/ai-config';
import { buildFallbackTrivia, sampleBankQuestions, validateTriviaContent, TRIVIA_SUBJECTS } from '@/lib/trivia';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const raw: unknown = await req.json();
    const subject = typeof (raw as Record<string, unknown>)?.subject === 'string' ? (raw as Record<string, unknown>).subject as string : '';
    const subjectKey = TRIVIA_SUBJECTS.find(item => item.toLowerCase() === subject.trim().toLowerCase()) ?? '';
    if (!subjectKey) {
      return NextResponse.json({ success: false, error: 'Choose one of the listed subject areas.' }, { status: 400 });
    }

    const openai = createOpenAIClient();
    if (openai && isAIConfigured()) {
      try {
        const response = await openai.chat.completions.create({
          model: getAIModel(),
          messages: [{
            role: 'system',
            content: `Generate school-friendly daily trivia about ${subjectKey}: one fascinating fact, one inspiring quote, and exactly 10 multiple-choice questions (4 options each, varying difficulty, correct answer index 0-3, no repeats). Return JSON { fact: "", quote: "", questions: [{ q: "", options: ["","","",""], answer: 0 }] }`
          }],
          response_format: { type: 'json_object' }
        });
        const content = response.choices[0].message.content;
        if (content) {
          const validated = validateTriviaContent(JSON.parse(content));
          // Malformed AI output must never reach pupils: fall back to the bank.
          if (validated) return NextResponse.json({ success: true, data: validated, source: 'ai' });
        }
      } catch (aiError) {
        console.warn('AI trivia generation failed, using fallback:', aiError instanceof Error ? aiError.name : 'unknown');
      }
    }

    // No AI configured, or AI output failed validation: the built-in bank keeps
    // the feature alive with fresh, subject-correct questions every broadcast.
    await new Promise(resolve => setTimeout(resolve, 300));
    const fallback = buildFallbackTrivia(subjectKey);
    return NextResponse.json({ success: true, data: { ...fallback, questions: sampleBankQuestions(subjectKey) }, source: 'bank' });
  } catch (error) {
    console.error('Trivia generation failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Failed to generate trivia.' }, { status: 500 });
  }
}
