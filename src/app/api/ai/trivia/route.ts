import { NextResponse } from 'next/server';
import { createOpenAIClient, getAIModel, isAIConfigured } from '@/lib/ai-config';
import { buildFallbackTrivia, buildTriviaPrompt, validateTriviaContent, TRIVIA_SECTIONS, TRIVIA_SUBJECTS, type TriviaSection } from '@/lib/trivia';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const raw: unknown = await req.json();
    const body = (raw ?? {}) as Record<string, unknown>;
    const subject = typeof body?.subject === 'string' ? body.subject : '';
    const subjectKey = TRIVIA_SUBJECTS.find(item => item.toLowerCase() === subject.trim().toLowerCase()) ?? '';
    if (!subjectKey) {
      return NextResponse.json({ success: false, error: 'Choose one of the listed subject areas.' }, { status: 400 });
    }
    const rawSection = typeof body.section === 'string' ? body.section.trim() : '';
    const section: TriviaSection = TRIVIA_SECTIONS.includes(rawSection as TriviaSection) ? rawSection as TriviaSection : 'ALL';

    const openai = createOpenAIClient();
    if (openai && isAIConfigured()) {
      try {
        const response = await openai.chat.completions.create({
          model: getAIModel(),
          messages: [{
            role: 'system',
            content: buildTriviaPrompt(subjectKey, section)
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
    // the feature alive with fresh, section-appropriate questions every broadcast.
    await new Promise(resolve => setTimeout(resolve, 300));
    return NextResponse.json({ success: true, data: buildFallbackTrivia(subjectKey, section), source: 'bank' });
  } catch (error) {
    console.error('Trivia generation failed:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ success: false, error: 'Failed to generate trivia.' }, { status: 500 });
  }
}
