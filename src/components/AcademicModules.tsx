import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Plus,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Calendar as CalendarIcon,
  Download,
  Users,
  Layers,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  Profile,
  Course,
  ClassGroup,
  Subject,
  Assignment,
  Submission,
  Examination,
  GradeRecord,
  AttendanceRecord,
  Classroom,
} from '../types.ts';

interface AcademicModulesProps {
  section: 'cursos' | 'disciplinas' | 'turmas' | 'avaliacoes' | 'trabalhos' | 'calendario';
  profile: Profile;
  activeInstitutionId: number | null;
  activeRole: string;
}

const QUESTION_TYPE_LABELS: Record<string, string> = {
  multiple_choice: 'Escolha Múltipla',
  true_false: 'Verdadeiro ou Falso',
  short_answer: 'Resposta Curta',
  essay: 'Desenvolvimento',
  matching: 'Associação',
  fill_blank: 'Preenchimento de Espaços',
  ordering: 'Ordenação',
  file_response: 'Resposta com Ficheiro',
};

export const AcademicModules: React.FC<AcademicModulesProps> = ({
  section,
  profile,
  activeInstitutionId,
  activeRole,
}) => {
  const isStaff = ['superadmin', 'institution_admin', 'director', 'teacher', 'trainer'].includes(activeRole);
  const [courses, setCourses] = useState<Course[]>([]);
  const [classes, setClasses] = useState<ClassGroup[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [mySubmissions, setMySubmissions] = useState<Submission[]>([]);
  const [exams, setExams] = useState<Examination[]>([]);
  const [grades, setGrades] = useState<GradeRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Course creation
  const [courseTitle, setCourseTitle] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [courseLevel, setCourseLevel] = useState('Ensino Secundário');
  const [courseHours, setCourseHours] = useState(60);
  const [courseDesc, setCourseDesc] = useState('');
  const [courseFree, setCourseFree] = useState(false);

  // Class creation
  const [classCourseId, setClassCourseId] = useState<number>(0);
  const [className, setClassName] = useState('');
  const [classGradeLevel, setClassGradeLevel] = useState('10.ª Classe');
  const [classShift, setClassShift] = useState('Manhã');

  // Subject creation
  const [subCourseId, setSubCourseId] = useState<number>(0);
  const [subName, setSubName] = useState('');
  const [subCode, setSubCode] = useState('');
  const [subIsTech, setSubIsTech] = useState(false);
  const [subUnits, setSubUnits] = useState('Unidade 1: Fundamentos\nUnidade 2: Aplicação Prática');

  // Assignment creation & submission
  const [asgSubId, setAsgSubId] = useState<number>(0);
  const [asgTitle, setAsgTitle] = useState('');
  const [asgInstr, setAsgInstr] = useState('');
  const [asgDue, setAsgDue] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [asgGroup, setAsgGroup] = useState(false);
  const [submitTargetId, setSubmitTargetId] = useState<number | null>(null);
  const [submitText, setSubmitText] = useState('');
  const [submitGroupMembers, setSubmitGroupMembers] = useState('');
  const [gradingTargetId, setGradingTargetId] = useState<number | null>(null);
  const [submissionsList, setSubmissionsList] = useState<Submission[]>([]);

  // Exam creation & attempt
  const [examSubId, setExamSubId] = useState<number>(0);
  const [examTitle, setExamTitle] = useState('');
  const [examDuration, setExamDuration] = useState(45);
  const [draftQuestions, setDraftQuestions] = useState<
    Array<{ questionType: string; prompt: string; options: string[]; correctAnswer: string; points: number }>
  >([
    {
      questionType: 'multiple_choice',
      prompt: '',
      options: ['Opção A', 'Opção B', 'Opção C'],
      correctAnswer: 'Opção A',
      points: 4,
    },
  ]);
  const [activeExamDetail, setActiveExamDetail] = useState<{
    exam: Examination;
    questions: Array<{ id: number; questionType: string; prompt: string; options: string[]; points: number }>;
    attempts: Array<{ id: number; studentName?: string; totalScore: number; status: string }>;
  } | null>(null);
  const [examAnswers, setExamAnswers] = useState<Record<string, string>>({});

  // Calendar filter
  const [calendarView, setCalendarView] = useState<'daily' | 'weekly' | 'monthly'>('weekly');

  useEffect(() => {
    loadData();
  }, [activeInstitutionId, section]);

  async function loadData() {
    setLoading(true);
    try {
      const qs = activeInstitutionId ? `?institutionId=${activeInstitutionId}` : '';
      const [cRes, clRes, sRes, aRes, eRes, gRes, atRes, rmRes] = await Promise.all([
        authFetch(`/api/courses${qs}`),
        authFetch(`/api/classes${qs}`),
        authFetch(`/api/subjects${qs}`),
        authFetch(`/api/assignments${qs}`),
        authFetch(`/api/exams${qs}`),
        authFetch(`/api/grades${qs}`),
        authFetch(`/api/attendance${qs}`),
        authFetch(`/api/classrooms${qs}`),
      ]);
      const [cD, clD, sD, aD, eD, gD, atD, rmD] = await Promise.all([
        cRes.json(),
        clRes.json(),
        sRes.json(),
        aRes.json(),
        eRes.json(),
        gRes.json(),
        atRes.json(),
        rmRes.json(),
      ]);

      setCourses(cD.courses ?? []);
      setClasses(clD.classes ?? []);
      setSubjects(sD.subjects ?? []);
      setAssignments(aD.assignments ?? []);
      setMySubmissions(aD.mySubmissions ?? []);
      setExams(eD.exams ?? []);
      setGrades(gD.grades ?? []);
      setAttendance(atD.attendance ?? []);
      setClassrooms(rmD.classrooms ?? []);

      if (cD.courses?.length) {
        setClassCourseId((prev) => prev || cD.courses[0].id);
        setSubCourseId((prev) => prev || cD.courses[0].id);
      }
      if (sD.subjects?.length) {
        setAsgSubId((prev) => prev || sD.subjects[0].id);
        setExamSubId((prev) => prev || sD.subjects[0].id);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) {
      setFeedbackMsg('Seleccione ou crie primeiro uma instituição no painel Início.');
      return;
    }
    const res = await authFetch('/api/courses', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        title: courseTitle,
        code: courseCode,
        level: courseLevel,
        durationHours: Number(courseHours),
        description: courseDesc,
        isFreeCourse: courseFree,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedbackMsg(data.error || 'Erro ao criar curso.');
      return;
    }
    setCourseTitle('');
    setCourseCode('');
    setCourseDesc('');
    setFeedbackMsg('Curso criado com sucesso.');
    await loadData();
  }

  async function handleEnroll(courseId: number) {
    const res = await authFetch('/api/enrollments', {
      method: 'POST',
      body: JSON.stringify({ courseId }),
    });
    const data = await res.json();
    setFeedbackMsg(res.ok ? 'Inscrição no curso confirmada.' : data.error || 'Erro na inscrição.');
  }

  async function handleCreateClass(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) return;
    const res = await authFetch('/api/classes', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        courseId: classCourseId,
        name: className,
        gradeLevel: classGradeLevel,
        shift: classShift,
      }),
    });
    if (res.ok) {
      setClassName('');
      setFeedbackMsg('Turma criada com sucesso.');
      await loadData();
    }
  }

  async function handleCreateSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) return;
    const res = await authFetch('/api/subjects', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        courseId: subCourseId,
        name: subName,
        code: subCode,
        isTechnology: subIsTech,
        syllabusUnits: subUnits.split('\n').map((s) => s.trim()).filter(Boolean),
      }),
    });
    if (res.ok) {
      setSubName('');
      setSubCode('');
      setSubIsTech(false);
      setFeedbackMsg('Disciplina criada e associada ao curso.');
      await loadData();
    }
  }

  async function handleCreateAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) return;
    const res = await authFetch('/api/assignments', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        subjectId: asgSubId,
        title: asgTitle,
        instructions: asgInstr,
        dueDate: asgDue,
        isGroupWork: asgGroup,
      }),
    });
    if (res.ok) {
      setAsgTitle('');
      setAsgInstr('');
      setFeedbackMsg('Trabalho publicado aos estudantes.');
      await loadData();
    }
  }

  async function handleSubmitWork(e: React.FormEvent) {
    e.preventDefault();
    if (!submitTargetId) return;
    const res = await authFetch(`/api/assignments/${submitTargetId}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        contentText: submitText,
        groupMembers: submitGroupMembers || null,
      }),
    });
    if (res.ok) {
      setSubmitTargetId(null);
      setSubmitText('');
      setFeedbackMsg('Trabalho entregue com sucesso.');
      await loadData();
    }
  }

  async function handleLoadSubmissions(assignmentId: number) {
    setGradingTargetId(assignmentId);
    const res = await authFetch(`/api/assignments/${assignmentId}/submissions`);
    const data = await res.json();
    setSubmissionsList(data.submissions ?? []);
  }

  async function handleGradeSubmission(submissionId: number, score: number, feedback: string) {
    const res = await authFetch(`/api/submissions/${submissionId}/grade`, {
      method: 'PATCH',
      body: JSON.stringify({ score, feedback, status: 'graded' }),
    });
    if (res.ok && gradingTargetId) {
      setFeedbackMsg('Correcção registada e nota lançada na pauta.');
      await handleLoadSubmissions(gradingTargetId);
      await loadData();
    }
  }

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    if (!activeInstitutionId) return;
    const validQs = draftQuestions.filter((q) => q.prompt.trim());
    if (validQs.length === 0) {
      setFeedbackMsg('Adicione pelo menos uma pergunta à avaliação.');
      return;
    }
    const res = await authFetch('/api/exams', {
      method: 'POST',
      body: JSON.stringify({
        institutionId: activeInstitutionId,
        subjectId: examSubId,
        title: examTitle,
        durationMinutes: Number(examDuration),
        questionList: validQs,
      }),
    });
    if (res.ok) {
      setExamTitle('');
      setFeedbackMsg('Avaliação publicada com sucesso.');
      await loadData();
    }
  }

  async function handleOpenExam(examId: number) {
    const res = await authFetch(`/api/exams/${examId}`);
    const data = await res.json();
    setActiveExamDetail(data);
    setExamAnswers({});
  }

  async function handleSubmitExam(e: React.FormEvent) {
    e.preventDefault();
    if (!activeExamDetail) return;
    const res = await authFetch(`/api/exams/${activeExamDetail.exam.id}/attempt`, {
      method: 'POST',
      body: JSON.stringify({ answers: examAnswers }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedbackMsg(data.error || 'Erro ao submeter teste.');
      return;
    }
    setFeedbackMsg(
      `Avaliação submetida! Pontuação automática: ${data.attempt.autoScore} valores.`,
    );
    await handleOpenExam(activeExamDetail.exam.id);
    await loadData();
  }

  function exportGradesCsv() {
    const header = 'Estudante,Disciplina,Avaliacao,Nota,Maximo,Data\n';
    const rows = grades
      .map(
        (g) =>
          `"${g.studentName || profile.fullName}","${g.subjectName || ''}","${g.title}",${g.score},${g.maxScore},"${g.createdAt}"`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pauta-sala-virtual.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {feedbackMsg && (
        <div className="bg-white dark:bg-[#122238] border border-[#1769AA] rounded-lg px-4 py-3 text-sm text-[#102D50] dark:text-white flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#1769AA] dark:text-[#45B9E8]" />
            {feedbackMsg}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="text-xs text-slate-500 hover:underline cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* COURSES */}
      {section === 'cursos' && (
        <div className="space-y-6">
          {isStaff && activeInstitutionId && (
            <form
              onSubmit={handleCreateCourse}
              className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#1769AA]" />
                <span>Criar Novo Curso</span>
              </h2>
              <div className="grid md:grid-cols-4 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium mb-1">Nome do curso</label>
                  <input
                    type="text"
                    required
                    value={courseTitle}
                    onChange={(e) => setCourseTitle(e.target.value)}
                    placeholder="Ex.: Ciências Físicas e Matemáticas"
                    className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Nível de ensino</label>
                  <select
                    value={courseLevel}
                    onChange={(e) => setCourseLevel(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  >
                    <option>Ensino Primário</option>
                    <option>Ensino Secundário (1.º Ciclo)</option>
                    <option>Ensino Secundário (2.º Ciclo)</option>
                    <option>Ensino Técnico-Profissional</option>
                    <option>Ensino Superior</option>
                    <option>Curso Livre / Formação</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Carga horária (h)</label>
                  <input
                    type="number"
                    min={1}
                    value={courseHours}
                    onChange={(e) => setCourseHours(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                  />
                </div>
              </div>
              <textarea
                rows={2}
                required
                value={courseDesc}
                onChange={(e) => setCourseDesc(e.target.value)}
                placeholder="Objectivos e plano curricular resumido..."
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={courseFree}
                    onChange={(e) => setCourseFree(e.target.checked)}
                  />
                  <span>Disponibilizar como curso livre público</span>
                </label>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#1769AA] hover:bg-[#102D50] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Publicar Curso
                </button>
              </div>
            </form>
          )}

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {loading ? (
              <p className="text-sm text-slate-500">A carregar cursos...</p>
            ) : courses.length === 0 ? (
              <div className="col-span-full bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-8 text-center text-sm text-slate-500">
                Nenhum curso disponível nesta instituição.
              </div>
            ) : (
              courses.map((c) => (
                <div
                  key={c.id}
                  className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {c.code} · {c.level} · {c.durationHours}h
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">{c.title}</h3>
                    <p className="text-sm text-[#263445]/80 dark:text-slate-300">{c.description}</p>
                  </div>
                  <div className="pt-4 border-t border-slate-100 dark:border-[#1E3554] flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 truncate">{c.instructorName}</span>
                    <button
                      type="button"
                      onClick={() => handleEnroll(c.id)}
                      className="px-3 py-1.5 bg-[#102D50] hover:bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Inscrever-me
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* CLASSES (TURMAS) */}
      {section === 'turmas' && (
        <div className="space-y-6">
          {isStaff && activeInstitutionId && courses.length > 0 && (
            <form
              onSubmit={handleCreateClass}
              className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-[#1769AA]" />
                <span>Criar Turma</span>
              </h2>
              <div className="grid md:grid-cols-4 gap-4">
                <select
                  value={classCourseId}
                  onChange={(e) => setClassCourseId(Number(e.target.value))}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder="Nome da turma (Ex.: Turma A)"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <input
                  type="text"
                  value={classGradeLevel}
                  onChange={(e) => setClassGradeLevel(e.target.value)}
                  placeholder="Classe / Ano"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <select
                  value={classShift}
                  onChange={(e) => setClassShift(e.target.value)}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  <option>Manhã</option>
                  <option>Tarde</option>
                  <option>Noite / Pós-Laboral</option>
                </select>
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Registar Turma
              </button>
            </form>
          )}

          <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F3F6FA] dark:bg-[#0B1626] border-b border-slate-200 dark:border-[#1E3554] text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3">Turma</th>
                  <th className="px-4 py-3">Curso</th>
                  <th className="px-4 py-3">Classe / Nível</th>
                  <th className="px-4 py-3">Turno</th>
                  <th className="px-4 py-3 text-right">Capacidade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E3554]">
                {classes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Nenhuma turma registada.
                    </td>
                  </tr>
                ) : (
                  classes.map((cl) => (
                    <tr key={cl.id} className="hover:bg-[#F3F6FA]/60 dark:hover:bg-[#1A2F4A]/40">
                      <td className="px-4 py-3 font-semibold text-[#102D50] dark:text-white">{cl.name}</td>
                      <td className="px-4 py-3">{cl.courseTitle}</td>
                      <td className="px-4 py-3">{cl.gradeLevel}</td>
                      <td className="px-4 py-3">{cl.shift}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{cl.capacity}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBJECTS (DISCIPLINAS) */}
      {section === 'disciplinas' && (
        <div className="space-y-6">
          {isStaff && activeInstitutionId && courses.length > 0 && (
            <form
              onSubmit={handleCreateSubject}
              className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#1769AA]" />
                <span>Criar Disciplina e Unidades Temáticas</span>
              </h2>
              <div className="grid md:grid-cols-3 gap-4">
                <select
                  value={subCourseId}
                  onChange={(e) => setSubCourseId(Number(e.target.value))}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={subName}
                  onChange={(e) => setSubName(e.target.value)}
                  placeholder="Nome da disciplina (Ex.: Física 11.ª)"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <input
                  type="text"
                  value={subCode}
                  onChange={(e) => setSubCode(e.target.value)}
                  placeholder="Código (opcional)"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
              </div>
              <textarea
                rows={3}
                value={subUnits}
                onChange={(e) => setSubUnits(e.target.value)}
                placeholder="Uma unidade temática por linha"
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <div className="flex flex-wrap items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subIsTech}
                    onChange={(e) => setSubIsTech(e.target.checked)}
                  />
                  <span>
                    Disciplina da área de Tecnologia (activa partilha e gravação de ecrã nas salas virtuais)
                  </span>
                </label>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Adicionar Disciplina
                </button>
              </div>
            </form>
          )}

          <div className="grid md:grid-cols-2 gap-6">
            {subjects.length === 0 ? (
              <div className="col-span-full bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-8 text-center text-sm text-slate-500">
                Sem disciplinas criadas até ao momento.
              </div>
            ) : (
              subjects.map((sub) => (
                <div
                  key={sub.id}
                  className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-3"
                >
                  <p className="text-xs text-slate-500">
                    {sub.code} · {sub.courseTitle} · Prof. {sub.teacherName}
                    {sub.isTechnology ? ' · Área Tecnológica (Ecrã/Gravação activos)' : ' · Slideshow e Documentos'}
                  </p>
                  <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">{sub.name}</h3>
                  <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-[#1E3554] pt-3">
                    {(sub.syllabusUnits || []).map((unit, idx) => (
                      <li key={idx}>• {unit}</li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ASSIGNMENTS (TRABALHOS) */}
      {section === 'trabalhos' && (
        <div className="space-y-6">
          {isStaff && activeInstitutionId && subjects.length > 0 && (
            <form
              onSubmit={handleCreateAssignment}
              className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#1769AA]" />
                <span>Publicar Trabalho Académico</span>
              </h2>
              <div className="grid md:grid-cols-3 gap-4">
                <select
                  value={asgSubId}
                  onChange={(e) => setAsgSubId(Number(e.target.value))}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={asgTitle}
                  onChange={(e) => setAsgTitle(e.target.value)}
                  placeholder="Título do trabalho"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <input
                  type="date"
                  value={asgDue}
                  onChange={(e) => setAsgDue(e.target.value)}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
              </div>
              <textarea
                rows={2}
                required
                value={asgInstr}
                onChange={(e) => setAsgInstr(e.target.value)}
                placeholder="Instruções e critérios de avaliação..."
                className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
              />
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={asgGroup} onChange={(e) => setAsgGroup(e.target.checked)} />
                  <span>Permitir trabalho em grupo</span>
                </label>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Publicar Trabalho
                </button>
              </div>
            </form>
          )}

          <div className="space-y-4">
            {assignments.length === 0 ? (
              <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-8 text-center text-sm text-slate-500">
                Nenhum trabalho publicado.
              </div>
            ) : (
              assignments.map((asg) => {
                const mine = mySubmissions.find((s) => s.assignmentId === asg.id);
                return (
                  <div
                    key={asg.id}
                    className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="text-xs text-slate-500">
                          {asg.subjectName} · Prazo: {asg.dueDate} · {asg.isGroupWork ? 'Grupo' : 'Individual'} · Máx.{' '}
                          {asg.maxScore} val.
                        </p>
                        <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">{asg.title}</h3>
                        <p className="text-sm text-[#263445]/85 dark:text-slate-300 mt-1">{asg.instructions}</p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setSubmitTargetId(submitTargetId === asg.id ? null : asg.id)}
                          className="px-3 py-1.5 bg-[#102D50] text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          {mine ? 'Reenviar Entrega' : 'Entregar Trabalho'}
                        </button>
                        {isStaff && (
                          <button
                            type="button"
                            onClick={() => handleLoadSubmissions(asg.id)}
                            className="px-3 py-1.5 border border-slate-300 dark:border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            Corrigir Entregas
                          </button>
                        )}
                      </div>
                    </div>

                    {mine && (
                      <div className="text-xs bg-[#F3F6FA] dark:bg-[#0B1626] p-3 rounded-lg border border-slate-200 dark:border-[#1E3554]">
                        Estado da sua entrega: <span className="font-semibold">{mine.status}</span>
                        {mine.score !== null && ` · Nota: ${mine.score}/${asg.maxScore}`}
                        {mine.feedback && ` · Comentário: ${mine.feedback}`}
                      </div>
                    )}

                    {submitTargetId === asg.id && (
                      <form onSubmit={handleSubmitWork} className="pt-3 border-t border-slate-200 dark:border-[#1E3554] space-y-3">
                        {asg.isGroupWork && (
                          <input
                            type="text"
                            value={submitGroupMembers}
                            onChange={(e) => setSubmitGroupMembers(e.target.value)}
                            placeholder="Nomes dos membros do grupo (separados por vírgula)"
                            className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                          />
                        )}
                        <textarea
                          rows={3}
                          required
                          value={submitText}
                          onChange={(e) => setSubmitText(e.target.value)}
                          placeholder="Escreva ou cole aqui a resolução do trabalho..."
                          className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                        />
                        <button
                          type="submit"
                          className="px-4 py-2 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          Confirmar Entrega
                        </button>
                      </form>
                    )}

                    {gradingTargetId === asg.id && isStaff && (
                      <div className="pt-3 border-t border-slate-200 dark:border-[#1E3554] space-y-3">
                        <h4 className="text-xs font-bold uppercase text-slate-500">Entregas Recebidas</h4>
                        {submissionsList.length === 0 ? (
                          <p className="text-xs text-slate-500">Nenhuma entrega submetida ainda.</p>
                        ) : (
                          submissionsList.map((sub) => (
                            <SubmissionGraderRow
                              key={sub.id}
                              submission={sub}
                              maxScore={asg.maxScore}
                              onGrade={handleGradeSubmission}
                            />
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* EXAMINATIONS & PAUTAS */}
      {section === 'avaliacoes' && (
        <div className="space-y-6">
          {isStaff && activeInstitutionId && subjects.length > 0 && (
            <form
              onSubmit={handleCreateExam}
              className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#1769AA]" />
                <span>Criar Avaliação Digital</span>
              </h2>
              <div className="grid md:grid-cols-3 gap-4">
                <select
                  value={examSubId}
                  onChange={(e) => setExamSubId(Number(e.target.value))}
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="Título da prova (Ex.: Teste Sumativo 1)"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
                <input
                  type="number"
                  min={5}
                  value={examDuration}
                  onChange={(e) => setExamDuration(Number(e.target.value))}
                  placeholder="Duração (min)"
                  className="px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                />
              </div>

              <div className="space-y-3">
                {draftQuestions.map((q, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] bg-[#F3F6FA] dark:bg-[#0B1626] space-y-2"
                  >
                    <div className="grid sm:grid-cols-3 gap-2">
                      <select
                        value={q.questionType}
                        onChange={(e) => {
                          const next = [...draftQuestions];
                          next[idx].questionType = e.target.value;
                          setDraftQuestions(next);
                        }}
                        className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded"
                      >
                        {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={q.correctAnswer}
                        onChange={(e) => {
                          const next = [...draftQuestions];
                          next[idx].correctAnswer = e.target.value;
                          setDraftQuestions(next);
                        }}
                        placeholder="Resposta correcta (para correcção automática)"
                        className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded"
                      />
                      <input
                        type="number"
                        min={1}
                        value={q.points}
                        onChange={(e) => {
                          const next = [...draftQuestions];
                          next[idx].points = Number(e.target.value);
                          setDraftQuestions(next);
                        }}
                        placeholder="Cotação"
                        className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded"
                      />
                    </div>
                    <input
                      type="text"
                      value={q.prompt}
                      onChange={(e) => {
                        const next = [...draftQuestions];
                        next[idx].prompt = e.target.value;
                        setDraftQuestions(next);
                      }}
                      placeholder={`Enunciado da questão ${idx + 1}...`}
                      className="w-full px-2.5 py-1.5 text-sm bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded"
                    />
                    {q.questionType === 'multiple_choice' && (
                      <input
                        type="text"
                        value={q.options.join(' | ')}
                        onChange={(e) => {
                          const next = [...draftQuestions];
                          next[idx].options = e.target.value.split('|').map((s) => s.trim());
                          setDraftQuestions(next);
                        }}
                        placeholder="Opções separadas por | (Ex.: Opção A | Opção B | Opção C)"
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded"
                      />
                    )}
                  </div>
                ))}
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setDraftQuestions([
                        ...draftQuestions,
                        { questionType: 'true_false', prompt: '', options: ['Verdadeiro', 'Falso'], correctAnswer: 'Verdadeiro', points: 2 },
                      ])
                    }
                    className="px-3 py-1.5 border border-slate-300 dark:border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    + Adicionar Questão
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 bg-[#1769AA] text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Publicar Avaliação
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Exam List & Interactive Runner */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <h3 className="font-display text-base font-bold text-[#102D50] dark:text-white">
                Provas e Testes Disponíveis
              </h3>
              {exams.length === 0 ? (
                <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 text-sm text-slate-500">
                  Nenhuma avaliação publicada.
                </div>
              ) : (
                exams.map((ex) => (
                  <div
                    key={ex.id}
                    className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-xs text-slate-500">
                        {ex.subjectName} · {ex.durationMinutes} min · {ex.totalPoints} val.
                      </p>
                      <p className="font-semibold text-sm text-[#102D50] dark:text-white">{ex.title}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenExam(ex.id)}
                      className="px-3 py-1.5 bg-[#102D50] text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      Abrir
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="lg:col-span-7">
              {activeExamDetail ? (
                <form
                  onSubmit={handleSubmitExam}
                  className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-5"
                >
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
                      {activeExamDetail.exam.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Duração: {activeExamDetail.exam.durationMinutes} min · Total: {activeExamDetail.exam.totalPoints} valores
                    </p>
                  </div>

                  {activeExamDetail.questions.map((q, idx) => (
                    <div key={q.id} className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] space-y-2">
                      <p className="text-xs text-slate-500">
                        Questão {idx + 1} · {QUESTION_TYPE_LABELS[q.questionType] || q.questionType} · {q.points} val.
                      </p>
                      <p className="text-sm font-medium text-[#102D50] dark:text-white">{q.prompt}</p>
                      {q.questionType === 'multiple_choice' || q.questionType === 'true_false' ? (
                        <div className="space-y-1.5">
                          {(q.options?.length ? q.options : ['Verdadeiro', 'Falso']).map((opt) => (
                            <label key={opt} className="flex items-center gap-2 text-sm cursor-pointer">
                              <input
                                type="radio"
                                name={`q-${q.id}`}
                                value={opt}
                                checked={examAnswers[String(q.id)] === opt}
                                onChange={(e) => setExamAnswers({ ...examAnswers, [String(q.id)]: e.target.value })}
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <textarea
                          rows={2}
                          value={examAnswers[String(q.id)] || ''}
                          onChange={(e) => setExamAnswers({ ...examAnswers, [String(q.id)]: e.target.value })}
                          placeholder="Escreva a sua resposta..."
                          className="w-full px-3 py-2 text-sm bg-[#F3F6FA] dark:bg-[#0B1626] border border-slate-300 dark:border-[#1E3554] rounded-lg"
                        />
                      )}
                    </div>
                  ))}

                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-[#1769AA] text-white text-sm font-semibold rounded-lg cursor-pointer"
                  >
                    Submeter Avaliação
                  </button>
                </form>
              ) : (
                <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-8 text-center text-sm text-slate-500">
                  Seleccione uma avaliação à esquerda para responder ou consultar tentativas.
                </div>
              )}
            </div>
          </div>

          {/* Pautas & Presenças */}
          <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
                Pauta e Registo de Notas (Escala 0–20)
              </h3>
              <button
                type="button"
                onClick={exportGradesCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#1E3554] text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar CSV</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-[#1E3554] text-xs text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Estudante</th>
                    <th className="py-2 pr-4">Disciplina</th>
                    <th className="py-2 pr-4">Avaliação</th>
                    <th className="py-2 text-right">Classificação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E3554]">
                  {grades.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        Nenhuma nota publicada ainda.
                      </td>
                    </tr>
                  ) : (
                    grades.map((g) => (
                      <tr key={g.id}>
                        <td className="py-2.5 pr-4">{g.studentName || profile.fullName}</td>
                        <td className="py-2.5 pr-4">{g.subjectName}</td>
                        <td className="py-2.5 pr-4">{g.title}</td>
                        <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                          {g.score}/{g.maxScore}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CALENDAR */}
      {section === 'calendario' && (
        <div className="bg-white dark:bg-[#122238] border border-slate-200 dark:border-[#1E3554] rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-[#1769AA] dark:text-[#45B9E8]" />
              <h2 className="font-display text-lg font-bold text-[#102D50] dark:text-white">
                Calendário e Horários Académicos
              </h2>
            </div>
            <div className="inline-flex gap-1 p-1 bg-[#F3F6FA] dark:bg-[#0B1626] rounded-lg">
              {(['daily', 'weekly', 'monthly'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setCalendarView(v)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                    calendarView === v ? 'bg-[#102D50] text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {v === 'daily' ? 'Diária' : v === 'weekly' ? 'Semanal' : 'Mensal'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] space-y-2">
              <p className="text-xs font-bold text-[#1769AA] dark:text-[#45B9E8]">Aulas Agendadas</p>
              {classrooms.length === 0 ? (
                <p className="text-xs text-slate-500">Sem aulas agendadas.</p>
              ) : (
                classrooms.map((r) => (
                  <div key={r.id} className="text-xs border-b border-slate-100 dark:border-[#1E3554] pb-2">
                    <p className="font-semibold text-[#102D50] dark:text-white">{r.title}</p>
                    <p className="text-slate-500 font-mono">
                      {r.scheduledDate} · {r.startTime} ({r.durationMinutes}m)
                    </p>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] space-y-2">
              <p className="text-xs font-bold text-[#1769AA] dark:text-[#45B9E8]">Prazos de Trabalhos</p>
              {assignments.length === 0 ? (
                <p className="text-xs text-slate-500">Sem prazos activos.</p>
              ) : (
                assignments.map((a) => (
                  <div key={a.id} className="text-xs border-b border-slate-100 dark:border-[#1E3554] pb-2">
                    <p className="font-semibold text-[#102D50] dark:text-white">{a.title}</p>
                    <p className="text-slate-500 font-mono">Entrega até {a.dueDate}</p>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-[#1E3554] space-y-2">
              <p className="text-xs font-bold text-[#1769AA] dark:text-[#45B9E8]">Presenças Recentes</p>
              {attendance.length === 0 ? (
                <p className="text-xs text-slate-500">Sem registos de presença.</p>
              ) : (
                attendance.slice(0, 6).map((att) => (
                  <div key={att.id} className="text-xs border-b border-slate-100 dark:border-[#1E3554] pb-2">
                    <p className="font-semibold text-[#102D50] dark:text-white">{att.subjectName}</p>
                    <p className="text-slate-500 font-mono">
                      {att.date} · {att.status === 'present' ? 'Presente' : att.status}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const SubmissionGraderRow: React.FC<{
  submission: Submission;
  maxScore: number;
  onGrade: (id: number, score: number, feedback: string) => Promise<void>;
}> = ({ submission, maxScore, onGrade }) => {
  const [score, setScore] = useState<number>(submission.score ?? Math.round(maxScore * 0.75));
  const [feedback, setFeedback] = useState<string>(submission.feedback ?? '');

  return (
    <div className="p-3 rounded-lg border border-slate-200 dark:border-[#1E3554] bg-[#F3F6FA] dark:bg-[#0B1626] space-y-2 text-xs">
      <div className="flex justify-between font-semibold">
        <span>{submission.studentName}</span>
        <span>Estado: {submission.status}</span>
      </div>
      <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{submission.contentText}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        <input
          type="number"
          min={0}
          max={maxScore}
          step="0.5"
          value={score}
          onChange={(e) => setScore(Number(e.target.value))}
          className="w-24 px-2 py-1 bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded"
        />
        <input
          type="text"
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="Comentário pedagógico..."
          className="flex-1 px-2 py-1 bg-white dark:bg-[#122238] border border-slate-300 dark:border-[#1E3554] rounded"
        />
        <button
          type="button"
          onClick={() => onGrade(submission.id, score, feedback)}
          className="px-3 py-1 bg-[#1769AA] text-white font-semibold rounded cursor-pointer"
        >
          Atribuir Nota
        </button>
      </div>
    </div>
  );
};
