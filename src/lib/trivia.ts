export type TriviaQuestion = { q: string; options: string[]; answer: number };
export type TriviaContent = { fact: string; quote: string; questions: TriviaQuestion[] };

export const TRIVIA_SUBJECTS = ['Science', 'History', 'Literature', 'Mathematics', 'Geography'] as const;
export const TRIVIA_QUESTION_COUNT = 10;
export const TRIVIA_SECONDS = 60;

const BANK: Record<string, TriviaQuestion[]> = {
  Science: [
    { q: 'Which planet is known as the Red Planet?', options: ['Venus', 'Mars', 'Jupiter', 'Saturn'], answer: 1 },
    { q: 'What is the chemical symbol for gold?', options: ['Ag', 'Go', 'Au', 'Gd'], answer: 2 },
    { q: 'What is the largest organ in the human body?', options: ['Heart', 'Brain', 'Liver', 'Skin'], answer: 3 },
    { q: 'Which gas do plants absorb from the air to make food?', options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'], answer: 2 },
    { q: 'What is the hardest natural substance on Earth?', options: ['Gold', 'Iron', 'Diamond', 'Platinum'], answer: 2 },
    { q: 'Which element is best known for keeping bones strong?', options: ['Iron', 'Calcium', 'Potassium', 'Zinc'], answer: 1 },
    { q: 'Roughly how fast does light travel?', options: ['3,000 km/s', '30,000 km/s', '300,000 km/s', '3,000,000 km/s'], answer: 2 },
    { q: 'Which organ pumps blood around the body?', options: ['Lungs', 'Heart', 'Kidney', 'Liver'], answer: 1 },
    { q: 'Which force pulls objects towards the Earth?', options: ['Magnetism', 'Friction', 'Gravity', 'Tension'], answer: 2 },
    { q: 'Which planet has the most known moons?', options: ['Earth', 'Mars', 'Saturn', 'Mercury'], answer: 2 },
    { q: 'What is the process by which plants make their food?', options: ['Respiration', 'Photosynthesis', 'Fermentation', 'Digestion'], answer: 1 },
    { q: 'What is the SI unit of force?', options: ['Joule', 'Newton', 'Watt', 'Pascal'], answer: 1 }
  ],
  History: [
    { q: 'Which is older: Oxford University or the Aztec Empire?', options: ['Oxford University', 'The Aztec Empire', 'They began the same year', 'Historians cannot tell'], answer: 0 },
    { q: 'Who was Nigeria’s first president?', options: ['Obafemi Awolowo', 'Nnamdi Azikiwe', 'Tafawa Balewa', 'Yakubu Gowon'], answer: 1 },
    { q: 'Who wrote “Things Fall Apart”?', options: ['Wole Soyinka', 'Chimamanda Ngozi Adichie', 'Chinua Achebe', 'Buchi Emecheta'], answer: 2 },
    { q: 'In which year did Nigeria gain independence?', options: ['1957', '1960', '1963', '1966'], answer: 1 },
    { q: 'The Great Pyramid of Giza was built by which civilisation?', options: ['Romans', 'Greeks', 'Ancient Egyptians', 'Mayans'], answer: 2 },
    { q: 'In which year did humans first land on the Moon?', options: ['1959', '1965', '1969', '1972'], answer: 2 },
    { q: 'The Nigerian civil war ended in which year?', options: ['1967', '1968', '1970', '1975'], answer: 2 },
    { q: 'Machu Picchu was built by which empire?', options: ['Aztec', 'Inca', 'Maya', 'Ottoman'], answer: 1 },
    { q: 'The Rosetta Stone helped scholars read which script?', options: ['Cuneiform', 'Egyptian hieroglyphs', 'Linear B', 'Sanskrit'], answer: 1 },
    { q: 'Nigeria’s capital moved from Lagos to Abuja in which year?', options: ['1987', '1991', '1995', '1999'], answer: 1 },
    { q: 'Who led Britain as Prime Minister for most of the Second World War?', options: ['Neville Chamberlain', 'Winston Churchill', 'Clement Attlee', 'Anthony Eden'], answer: 1 },
    { q: 'Which ancient city-state is credited with inventing democracy?', options: ['Sparta', 'Athens', 'Rome', 'Thebes'], answer: 1 }
  ],
  Literature: [
    { q: 'Who painted the Mona Lisa?', options: ['Vincent van Gogh', 'Pablo Picasso', 'Leonardo da Vinci', 'Claude Monet'], answer: 2 },
    { q: 'Who wrote “Romeo and Juliet”?', options: ['Christopher Marlowe', 'William Shakespeare', 'Charles Dickens', 'Jane Austen'], answer: 1 },
    { q: 'Which Nigerian writer won the Nobel Prize in Literature in 1986?', options: ['Wole Soyinka', 'Chinua Achebe', 'Ben Okri', 'John Pepper Clark'], answer: 0 },
    { q: 'Who created the Harry Potter series?', options: ['J.K. Rowling', 'J.R.R. Tolkien', 'C.S. Lewis', 'Roald Dahl'], answer: 0 },
    { q: 'Who wrote the poem “Invictus”?', options: ['Rudyard Kipling', 'William Ernest Henley', 'William Wordsworth', 'Lord Byron'], answer: 1 },
    { q: 'Which instrument has 88 keys?', options: ['Guitar', 'Piano', 'Harp', 'Organ'], answer: 1 },
    { q: 'Who sculpted the statue of David?', options: ['Donatello', 'Michelangelo', 'Bernini', 'Rodin'], answer: 1 },
    { q: 'Which novel opens the line “It was a bright cold day in April…”?', options: ['1984', 'Animal Farm', 'Oliver Twist', 'Great Expectations'], answer: 0 },
    { q: 'Who wrote “Oliver Twist”?', options: ['Jane Austen', 'Emily Brontë', 'Charles Dickens', 'George Eliot'], answer: 2 },
    { q: 'Origami is the traditional art of folding what?', options: ['Cloth', 'Paper', 'Leaves', 'Wire'], answer: 1 },
    { q: 'Which Shakespeare play opens with the line “Who’s there?”', options: ['Macbeth', 'Hamlet', 'Othello', 'King Lear'], answer: 1 },
    { q: 'Who wrote “Purple Hibiscus”?', options: ['Chimamanda Ngozi Adichie', 'Buchi Emecheta', 'Flora Nwapa', 'Sefi Atta'], answer: 0 }
  ],
  Mathematics: [
    { q: 'A “jiffy” is a real unit of time. How long is it?', options: ['1/1000 of a second', '1/100 of a second', '1 second', '1 minute'], answer: 1 },
    { q: 'What is the value of Pi to two decimal places?', options: ['3.12', '3.14', '3.16', '3.18'], answer: 1 },
    { q: 'What is the only even prime number?', options: ['0', '1', '2', '4'], answer: 2 },
    { q: 'What is the sum of the angles in a triangle?', options: ['90°', '180°', '270°', '360°'], answer: 1 },
    { q: 'What is the name for 1 followed by 100 zeros?', options: ['Googol', 'Billion', 'Trillion', 'Infinity'], answer: 0 },
    { q: 'In the Fibonacci sequence 0, 1, 1, 2, 3, 5, … what comes next?', options: ['7', '8', '9', '10'], answer: 1 },
    { q: 'What is the square root of 144?', options: ['10', '11', '12', '14'], answer: 2 },
    { q: 'Which branch of mathematics studies shapes and space?', options: ['Algebra', 'Geometry', 'Calculus', 'Statistics'], answer: 1 },
    { q: 'What is the Roman numeral for 50?', options: ['C', 'L', 'X', 'D'], answer: 1 },
    { q: 'How many sides does a heptagon have?', options: ['6', '7', '8', '9'], answer: 1 },
    { q: 'What is 7 × 8?', options: ['54', '56', '63', '64'], answer: 1 },
    { q: 'What is the result of a division called?', options: ['Product', 'Quotient', 'Sum', 'Difference'], answer: 1 }
  ],
  Geography: [
    { q: 'What is the capital of Nigeria?', options: ['Lagos', 'Abuja', 'Kano', 'Port Harcourt'], answer: 1 },
    { q: 'Which is generally considered the longest river in the world?', options: ['Amazon', 'Nile', 'Yangtze', 'Mississippi'], answer: 1 },
    { q: 'How many continents are there?', options: ['5', '6', '7', '8'], answer: 2 },
    { q: 'What is the largest hot desert in the world?', options: ['Gobi', 'Sahara', 'Kalahari', 'Arabian'], answer: 1 },
    { q: 'Which country has the most natural lakes?', options: ['Russia', 'Canada', 'USA', 'Finland'], answer: 1 },
    { q: 'What is the highest mountain above sea level?', options: ['K2', 'Mount Everest', 'Kilimanjaro', 'Denali'], answer: 1 },
    { q: 'Which river gives the Niger Delta its name?', options: ['Benue', 'Niger', 'Kaduna', 'Osun'], answer: 1 },
    { q: 'What is the largest ocean on Earth?', options: ['Atlantic', 'Indian', 'Pacific', 'Arctic'], answer: 2 },
    { q: 'The Great Barrier Reef lies off which country?', options: ['Brazil', 'Australia', 'India', 'Mexico'], answer: 1 },
    { q: 'What is the capital of Kenya?', options: ['Kampala', 'Nairobi', 'Dodoma', 'Kigali'], answer: 1 },
    { q: 'Which line divides the Earth into northern and southern halves?', options: ['Prime Meridian', 'Equator', 'Tropic of Cancer', 'Arctic Circle'], answer: 1 },
    { q: 'Which is the largest country in Africa by area?', options: ['Sudan', 'Algeria', 'DR Congo', 'Nigeria'], answer: 1 }
  ]
};

const FALLBACK_FACTS: Record<string, { fact: string; quote: string }[]> = {
  Science: [
    { fact: 'If you removed all the empty space in our atoms, the entire human race would fit inside the volume of a sugar cube.', quote: '“Science is a way of thinking much more than it is a body of knowledge.” — Carl Sagan' },
    { fact: 'A day on Venus is longer than a year on Venus: it spins slower than it orbits.', quote: '“Somewhere, something incredible is waiting to be known.” — Carl Sagan' }
  ],
  History: [
    { fact: 'Oxford University is older than the Aztec Empire: teaching began at Oxford in 1096, while the Aztec Empire began in 1428.', quote: '“Those who cannot remember the past are condemned to repeat it.” — George Santayana' },
    { fact: 'Cleopatra lived closer in time to the first Moon landing than to the building of the Great Pyramid.', quote: '“History is not the past. It is the present.” — James Baldwin' }
  ],
  Literature: [
    { fact: 'The shortest complete sentence in English is “I am.” — a subject and a verb in two letters.', quote: '“The more that you read, the more things you will know.” — Dr. Seuss' },
    { fact: 'Nigeria’s national anthem changed back to “Nigeria, We Hail Thee” in 2024, 46 years after it was first replaced.', quote: '“A room without books is like a body without a soul.” — Cicero' }
  ],
  Mathematics: [
    { fact: 'A “jiffy” is an actual unit of time: 1/100th of a second.', quote: '“Pure mathematics is, in its way, the poetry of logical ideas.” — Albert Einstein' },
    { fact: 'Shuffle a deck of cards properly and the order you hold has almost certainly never existed before in history.', quote: '“Mathematics knows no races or geographic boundaries.” — David Hilbert' }
  ],
  Geography: [
    { fact: 'The Sahara Desert is almost as large as the entire United States.', quote: '“The world is a book and those who do not travel read only one page.” — Augustine of Hippo' },
    { fact: 'Lagos is one of the fastest-growing cities in Africa, home to more people than most countries.', quote: '“Geography is the study of the earth as the home of humanity.” — Susan Hanson' }
  ]
};

function shuffled<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Ten fresh questions for a subject, sampled from the built-in bank. */
export function sampleBankQuestions(subject: string, count = TRIVIA_QUESTION_COUNT): TriviaQuestion[] {
  const pool = BANK[subject] ?? BANK.Science;
  return shuffled(pool).slice(0, Math.min(count, pool.length)).map(item => ({ ...item, options: [...item.options] }));
}

/** Fact + quote + questions without AI, rotated by day so repeats feel fresh. */
export function buildFallbackTrivia(subject: string): TriviaContent {
  const key = Object.keys(FALLBACK_FACTS).includes(subject) ? subject : 'Science';
  const pair = FALLBACK_FACTS[key];
  const day = Math.floor(Date.now() / 86_400_000);
  return { ...pair[day % pair.length], questions: sampleBankQuestions(key) };
}

/**
 * Validate AI-produced trivia. Anything malformed returns null so callers fall
 * back to the bank instead of shipping broken quizzes to pupils.
 */
export function validateTriviaContent(value: unknown): TriviaContent | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.fact !== 'string' || typeof record.quote !== 'string') return null;
  if (!record.fact.trim() || !record.quote.trim()) return null;
  if (!Array.isArray(record.questions) || record.questions.length !== TRIVIA_QUESTION_COUNT) return null;
  const questions: TriviaQuestion[] = [];
  for (const raw of record.questions) {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    if (typeof item.q !== 'string' || !item.q.trim()) return null;
    if (!Array.isArray(item.options) || item.options.length !== 4) return null;
    if (item.options.some(option => typeof option !== 'string' || !option.trim())) return null;
    if (typeof item.answer !== 'number' || !Number.isInteger(item.answer) || item.answer < 0 || item.answer > 3) return null;
    questions.push({ q: item.q.trim(), options: item.options.map(option => String(option).trim()), answer: item.answer });
  }
  return { fact: record.fact.trim(), quote: record.quote.trim(), questions };
}

/** Server-side grading: clients never receive the answer indices. */
export function gradeTrivia(questions: TriviaQuestion[], answers: unknown): number | null {
  if (!Array.isArray(answers) || answers.length !== questions.length) return null;
  let score = 0;
  for (let i = 0; i < questions.length; i += 1) {
    const pick = answers[i];
    if (typeof pick === 'number' && Number.isInteger(pick) && pick >= 0 && pick <= 3 && pick === questions[i].answer) score += 1;
  }
  return score;
}

/** Questions without answer indices, safe for pupils' browsers. */
export function stripAnswers(questions: TriviaQuestion[]) {
  return questions.map(item => ({ q: item.q, options: item.options }));
}
