import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export interface AiTutorInput {
  mode: 'student_tutor' | 'teacher_planner';
  subjectContext: string;
  educationLevel: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  prompt: string;
  documentExcerpt?: string;
}

export async function generateEducationalResponse(input: AiTutorInput): Promise<string> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('A chave da API de IA não está configurada no servidor.');
  }

  const baseRules =
    'Responde sempre em Português de Portugal claro e acessível, adaptado ao contexto educativo de Moçambique e da Lusofonia. ' +
    'Sê rigoroso, pedagógico e honesto: nunca inventes referências bibliográficas, resultados académicos, notas ou factos não verificados. ' +
    'Se não tiveres certeza sobre uma fonte, indica-o explicitamente. ';

  const rolePrompt =
    input.mode === 'teacher_planner'
      ? `Atuas como Assistente Pedagógico para Docentes e Formadores na disciplina "${input.subjectContext}" (${input.educationLevel}). ` +
        'Ajuda a criar planos de aula estruturados, objectivos de aprendizagem, fichas de trabalho, propostas de testes e estratégias didácticas. ' +
        'Nota sempre que o conteúdo gerado deve ser revisto pelo professor antes da publicação.'
      : `Atuas como Tutor Educativo da SALA VIRTUAL para um estudante do nível "${input.educationLevel}" na disciplina "${input.subjectContext}". ` +
        'Explica conceitos passo a passo, dá exemplos concretos e práticos, apoia a interpretação de textos, sugere métodos de estudo e propõe exercícios de consolidação adequados à faixa etária e ao nível de ensino.';

  const contextBlock = input.documentExcerpt
    ? `\n\nMaterial autorizado de referência fornecido pelo utilizador:\n"""\n${input.documentExcerpt.slice(0, 6000)}\n"""`
    : '';

  const conversationText = input.history
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'Utilizador' : 'Tutor IA'}: ${m.text}`)
    .join('\n\n');

  const fullPrompt = conversationText
    ? `${conversationText}\n\nUtilizador: ${input.prompt}`
    : input.prompt;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: fullPrompt,
    config: {
      systemInstruction: `${baseRules}\n${rolePrompt}${contextBlock}`,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return (
    response.text ??
    'Não foi possível gerar uma resposta educativa neste momento. Tenta reformular a questão.'
  );
}
