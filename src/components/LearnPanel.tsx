// Правая панель режима «Обучение»: список уроков и карточка активного урока.
import { useLayoutEffect, useRef } from 'react';
import { lessonIdOfTask, type Lesson } from '../lib/lessons';
import type { Color } from '../types';

const PANEL_TRANSITION_MS = 220;
const PANEL_TRANSITION_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const panelEnterKeyframes: Keyframe[] = [
  { opacity: 0, transform: 'translate3d(0, 10px, 0)' },
  { opacity: 1, transform: 'translate3d(0, 0, 0)' },
];
const panelEnterOptions: KeyframeAnimationOptions = {
  duration: PANEL_TRANSITION_MS,
  easing: PANEL_TRANSITION_EASE,
};

export type LearnTaskStatus = 'solving' | 'wrong' | 'solved';

interface LearnPanelProps {
  lessons: Lesson[];
  lessonIndex: number;
  taskIndex: number;
  completedLessons: Set<string>;
  doneTasks: Set<string>;
  taskStatus: LearnTaskStatus;
  turn: Color;
  onSelectLesson: (index: number) => void;
  onRetryTask: () => void;
  onNextTask: () => void;
}

export function LearnPanel({
  lessons,
  lessonIndex,
  taskIndex,
  completedLessons,
  doneTasks,
  taskStatus,
  turn,
  onSelectLesson,
  onRetryTask,
  onNextTask,
}: LearnPanelProps) {
  const safeLessonIndex = Math.max(0, Math.min(lessons.length - 1, lessonIndex));
  const lesson = lessons[safeLessonIndex];
  const safeTaskIndex = Math.max(0, Math.min(lesson.tasks.length - 1, taskIndex));
  const task = lesson.tasks[safeTaskIndex];
  const lastTaskInLesson = safeTaskIndex >= lesson.tasks.length - 1;
  const lastLesson = safeLessonIndex >= lessons.length - 1;
  const lessonDone = completedLessons.has(lesson.id);
  const completedCount = lessons.filter((item) => completedLessons.has(item.id)).length;
  const allLessonsDone = completedCount >= lessons.length;

  const cardRef = useRef<HTMLDivElement>(null);
  const taskRef = useRef<HTMLDivElement>(null);
  const prevLessonIdRef = useRef(lesson.id);
  const mountedRef = useRef(false);

  // Плавный переход карточки теории/практики при смене урока и блока практики
  // при переходе к следующему заданию.
  useLayoutEffect(() => {
    const lessonChanged = prevLessonIdRef.current !== lesson.id;
    prevLessonIdRef.current = lesson.id;
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const target = lessonChanged ? cardRef.current : taskRef.current;
    if (!target) return;
    try {
      target.animate(panelEnterKeyframes, panelEnterOptions);
    } catch {
      /* ignore */
    }
  }, [lesson.id, task.id]);

  return (
    <div className="training-panel">
      <div className="card training-head">
        <div className="card-head">
          <div className="card-title training-title">
            <span className="training-icon" aria-hidden="true">🎓</span>
            Обучение
          </div>
          <span className="training-pill">
            {completedCount}/{lessons.length}
          </span>
        </div>
        <div className="training-sub">Интерактивный курс для новичков</div>
      </div>

      <div className="card training-card lesson-list-card">
        <div className="section-label">УРОКИ</div>
        <div className="lesson-list max-h-[180px] overflow-y-auto overscroll-contain pr-1">
          {lessons.map((item, idx) => {
            const isActive = idx === safeLessonIndex;
            const isDone = completedLessons.has(item.id);
            const doneInLesson = item.tasks.filter((t) => doneTasks.has(lessonIdOfTask(item, t))).length;
            return (
              <button
                key={item.id}
                type="button"
                className={`lesson-row${isActive ? ' active' : ''}${isDone ? ' done' : ''}`}
                onClick={() => onSelectLesson(idx)}
              >
                <span className="lesson-row-num">{idx + 1}</span>
                <span className="lesson-row-body">
                  <span className="lesson-row-title">{item.title}</span>
                  <span className="lesson-row-sub">
                    {item.tasks.length} {item.tasks.length === 1 ? 'задание' : item.tasks.length < 5 ? 'задания' : 'заданий'}
                    {doneInLesson > 0 && !isDone ? ` · выполнено ${doneInLesson}` : ''}
                  </span>
                </span>
                <span className={`lesson-row-mark${isDone ? ' done' : ''}`} aria-label={isDone ? 'Урок пройден' : undefined}>
                  {isDone ? '✓' : '›'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="card training-card lesson-card" key={lesson.id} ref={cardRef}>
        <div className="card-head">
          <div className="lesson-title-row">
            <span className="lesson-icon" aria-hidden="true">{lesson.icon}</span>
            <div>
              <div className="lesson-title">{lesson.title}</div>
              <div className="lesson-progress-label">
                Урок {safeLessonIndex + 1} из {lessons.length}
                {lessonDone ? ' · пройден ✓' : ''}
              </div>
            </div>
          </div>
        </div>
        <p className="lesson-intro">{lesson.intro}</p>
        <ul className="lesson-bullets">
          {lesson.bullets.map((bullet, i) => (
            <li key={i}>{bullet}</li>
          ))}
        </ul>

        <div className="lesson-task-block" key={`${lesson.id}:${task.id}`} ref={taskRef}>
          <div className="lesson-task-head">
            <span className="section-label">ПРАКТИКА</span>
            <div className="lesson-task-dots" aria-label="Задания урока">
              {lesson.tasks.map((item, idx) => {
                const done = doneTasks.has(lessonIdOfTask(lesson, item));
                const current = idx === safeTaskIndex;
                return (
                  <span
                    key={item.id}
                    className={`lesson-dot${done ? ' done' : ''}${current ? ' current' : ''}`}
                    title={`Задание ${idx + 1}`}
                  >
                    {done ? '✓' : idx + 1}
                  </span>
                );
              })}
            </div>
          </div>
          <div className="lesson-task-prompt">
            <strong>Задание {safeTaskIndex + 1}.</strong> {task.prompt}
          </div>
          <div className="lesson-task-note">
            {task.hintArrows?.length
              ? 'Доступный ход подсвечен стрелкой на доске.'
              : 'Стрелки-подсказки нет — выберите ход сами.'}
          </div>

          {taskStatus === 'wrong' && (
            <div className="puzzle-status puzzle-status-wrong training-card-in" key="wrong" aria-live="polite">
              <div className="puzzle-status-head">
                <span className="status-cross" aria-hidden="true">✕</span>
                <span>Неверно, попробуйте ещё раз</span>
              </div>
              <div className="puzzle-status-text">
                {task.wrongHint ??
                  (task.hintArrows?.length
                    ? 'Посмотрите на подсказку на доске и попробуйте снова.'
                    : 'Оцените ценность фигур и защиту и попробуйте другой ход.')}
              </div>
              <div className="training-actions">
                <button type="button" className="btn-secondary training-btn" onClick={onRetryTask}>
                  Повторить
                </button>
              </div>
            </div>
          )}

          {taskStatus === 'solved' && (
            <div className="puzzle-status puzzle-status-solved training-card-in" key="solved" aria-live="polite">
              <div className="puzzle-status-head">
                <span className="status-check" aria-hidden="true">✓</span>
                <span>Задание выполнено!</span>
              </div>
              <div className="puzzle-status-text">{task.successText}</div>
              {!lastTaskInLesson || !lastLesson ? (
                <button type="button" className="btn-primary training-btn-full" onClick={onNextTask}>
                  {lastTaskInLesson ? 'Следующий урок →' : 'Следующее задание →'}
                </button>
              ) : allLessonsDone ? (
                <div className="lesson-final-note">Курс пройден! 🎉</div>
              ) : (
                <div className="lesson-final-note">
                  Урок пройден! ✓ Пройдено уроков: {completedCount} из {lessons.length}.
                </div>
              )}
            </div>
          )}

          {taskStatus === 'solving' && (
            <div className="puzzle-status puzzle-status-turn training-card-in" key="solving" aria-live="polite">
              <div className="puzzle-status-head">
                <span className={`turn-dot turn-dot-${turn}`} aria-hidden="true" />
                <span>Сделайте ход на доске</span>
              </div>
              <div className="puzzle-status-text">Ход {turn === 'b' ? 'чёрных' : 'белых'}.</div>
            </div>
          )}
        </div>

        {allLessonsDone && lastLesson && taskStatus !== 'solved' && (
          <div className="lesson-final-note">Все уроки курса пройдены. Отличная работа! 🎉</div>
        )}
      </div>
    </div>
  );
}
