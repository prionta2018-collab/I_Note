import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { GraduationCap, Play, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { makeId } from '../lib/id';
import type { Flashcard, StudySet } from '../types';

function scheduleSM2(card: Flashcard, quality: 0 | 2 | 4 | 5): Flashcard {
  let { easeFactor, intervalDays, repetitions } = card;
  if (quality < 3) {
    repetitions = 0;
    intervalDays = quality === 0 ? 0.01 : 0.25;
  } else {
    if (repetitions === 0) intervalDays = 1;
    else if (repetitions === 1) intervalDays = 4;
    else intervalDays = Math.round(intervalDays * easeFactor);
    repetitions += 1;
    easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  }
  return {
    ...card,
    easeFactor,
    intervalDays,
    repetitions,
    dueAt: Date.now() + intervalDays * 86400_000,
  };
}

export const StudySetsView: React.FC = () => {
  const { studySets, saveStudySet, deleteStudySet, toast } = useAppStore();
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [reviewQueue, setReviewQueue] = useState<Flashcard[]>([]);
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [newDeckTitle, setNewDeckTitle] = useState('');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');

  const activeSet = studySets.find((s) => s.id === selectedSetId) ?? null;

  const currentReviewCard = reviewQueue[cardIdx] ?? null;

  const handleCreateDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeckTitle.trim()) return;
    const set: StudySet = {
      id: makeId('ss'),
      title: newDeckTitle.trim(),
      description: 'Active recall study deck',
      tags: [],
      cards: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await saveStudySet(set);
    setNewDeckTitle('');
    setSelectedSetId(set.id);
    toast('Study set created', 'success');
  };

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSet || !front.trim() || !back.trim()) return;
    const card: Flashcard = {
      id: makeId('crd'),
      front: front.trim(),
      back: back.trim(),
      intervalDays: 0,
      easeFactor: 2.5,
      repetitions: 0,
      dueAt: Date.now() - 1000,
      createdAt: Date.now(),
    };
    await saveStudySet({ ...activeSet, cards: [...activeSet.cards, card] });
    setFront('');
    setBack('');
  };

  const handleGrade = async (quality: 0 | 2 | 4 | 5) => {
    if (!activeSet) return;
    const card = reviewQueue[cardIdx];
    if (!card) return;
    const updatedCard = scheduleSM2(card, quality);
    await saveStudySet({
      ...activeSet,
      cards: activeSet.cards.map((c) => (c.id === card.id ? updatedCard : c)),
    });
    setFlipped(false);
    if (cardIdx + 1 >= reviewQueue.length) {
      setReviewing(false);
      setReviewQueue([]);
      setCardIdx(0);
      toast('Session complete! Great active recall.', 'success');
    } else {
      setCardIdx((i) => i + 1);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold">Study Sets & Spaced Repetition</h3>
          <p className="text-xs text-ink-subtle mt-0.5">
            Active-recall flashcards scheduled with SM-2 spaced repetition intervals.
          </p>
        </div>
        <form onSubmit={handleCreateDeck} className="flex gap-2">
          <input
            value={newDeckTitle}
            onChange={(e) => setNewDeckTitle(e.target.value)}
            placeholder="New deck title…"
            className="px-3.5 py-2 rounded-full text-xs bg-white dark:bg-studio-surface border border-black/10 dark:border-white/10 outline-none focus:ring-2 focus:ring-studio-accent"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-full text-xs font-semibold bg-studio-accent text-white flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> Deck
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {studySets.map((set) => {
          const due = set.cards.filter((c) => c.dueAt <= Date.now()).length;
          return (
            <div
              key={set.id}
              onClick={() => setSelectedSetId(set.id)}
              className={`cursor-pointer p-5 rounded-2xl bg-white dark:bg-studio-surface border transition shadow-sm hover:shadow-paper ${
                selectedSetId === set.id
                  ? 'border-studio-accent ring-2 ring-studio-accent/20'
                  : 'border-black/8 dark:border-white/8'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-studio-accent-soft dark:bg-studio-accent/20 flex items-center justify-center">
                  <GraduationCap className="w-5 h-5 text-studio-accent" />
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (confirm(`Delete "${set.title}"?`)) {
                      void deleteStudySet(set.id);
                      if (selectedSetId === set.id) setSelectedSetId(null);
                    }
                  }}
                  className="p-1.5 rounded-lg text-ink-subtle hover:text-rose-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <h4 className="mt-3 text-sm font-bold">{set.title}</h4>
              <p className="text-xs text-ink-subtle mt-1">{set.description}</p>
              <div className="mt-4 flex items-center justify-between text-xs">
                <span className="font-medium text-ink-muted">{set.cards.length} cards</span>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
                  {due} due
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected deck editor */}
      {activeSet && (
        <div className="bg-white dark:bg-studio-surface rounded-2xl border border-black/8 dark:border-white/8 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-base font-bold">{activeSet.title}</h4>
              <p className="text-xs text-ink-subtle">{activeSet.cards.length} flashcards</p>
            </div>
            {activeSet.cards.length > 0 && (
              <button
                onClick={() => {
                  const now = Date.now();
                  const due = activeSet.cards.filter((c) => c.dueAt <= now);
                  setReviewQueue(due.length ? due : [...activeSet.cards]);
                  setCardIdx(0);
                  setFlipped(false);
                  setReviewing(true);
                }}
                className="px-4 py-2 rounded-full text-xs font-semibold bg-studio-accent text-white flex items-center gap-1.5 shadow-sm"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Study Now
              </button>
            )}
          </div>

          <form onSubmit={handleAddCard} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              value={front}
              onChange={(e) => setFront(e.target.value)}
              placeholder="Front (Question / Term)"
              className="sm:col-span-5 px-3 py-2 rounded-xl text-xs bg-paper-50 dark:bg-studio-elevated border border-black/10 dark:border-white/10 outline-none focus:ring-2 focus:ring-studio-accent"
            />
            <input
              value={back}
              onChange={(e) => setBack(e.target.value)}
              placeholder="Back (Answer / Definition)"
              className="sm:col-span-5 px-3 py-2 rounded-xl text-xs bg-paper-50 dark:bg-studio-elevated border border-black/10 dark:border-white/10 outline-none focus:ring-2 focus:ring-studio-accent"
            />
            <button
              type="submit"
              className="sm:col-span-2 px-3 py-2 rounded-xl text-xs font-semibold bg-studio-accent text-white"
            >
              Add Card
            </button>
          </form>

          <div className="divide-y divide-black/5 dark:divide-white/5">
            {activeSet.cards.map((c) => (
              <div key={c.id} className="py-3 flex items-start justify-between gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 text-xs">
                  <div className="font-medium">{c.front}</div>
                  <div className="text-ink-muted dark:text-slate-300">{c.back}</div>
                </div>
                <button
                  onClick={() =>
                    void saveStudySet({
                      ...activeSet,
                      cards: activeSet.cards.filter((x) => x.id !== c.id),
                    })
                  }
                  className="text-ink-subtle hover:text-rose-500 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Fullscreen Flip Review Modal (Portal so backdrop covers entire app above blurred sidebar) */}
      {reviewing && activeSet && currentReviewCard &&
        createPortal(
          <div className="fixed inset-0 z-[80] flex flex-col items-center justify-center p-6 bg-black/60 backdrop-blur-md">
          <div className="w-full max-w-xl space-y-5">
            <div className="flex items-center justify-between text-white">
              <div className="text-sm font-semibold">
                {activeSet.title} · {cardIdx + 1} / {reviewQueue.length}
              </div>
              <button
                onClick={() => {
                  setReviewing(false);
                  setReviewQueue([]);
                }}
                className="p-2 rounded-full bg-white/15 hover:bg-white/25"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              onClick={() => setFlipped((f) => !f)}
              className="flashcard-perspective w-full h-72 cursor-pointer"
            >
              <div className={`flashcard-inner relative w-full h-full ${flipped ? 'is-flipped' : ''}`}>
                <div className="flashcard-face absolute inset-0 rounded-3xl bg-white dark:bg-studio-surface shadow-2xl p-8 flex flex-col items-center justify-center text-center">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-studio-accent mb-3">
                    Question
                  </span>
                  <p className="text-xl font-semibold leading-relaxed">{currentReviewCard.front}</p>
                  <span className="mt-6 text-xs text-ink-subtle flex items-center gap-1">
                    <RotateCw className="w-3.5 h-3.5" /> Tap card to reveal answer
                  </span>
                </div>
                <div className="flashcard-face flashcard-back absolute inset-0 rounded-3xl bg-studio-accent text-white shadow-2xl p-8 flex flex-col items-center justify-center text-center">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-white/75 mb-3">
                    Answer
                  </span>
                  <p className="text-xl font-semibold leading-relaxed">{currentReviewCard.back}</p>
                </div>
              </div>
            </div>

            {flipped && (
              <div className="grid grid-cols-4 gap-2.5 animate-fade-in-up">
                <button
                  onClick={() => void handleGrade(0)}
                  className="py-3 rounded-2xl bg-rose-500 text-white text-xs font-bold shadow"
                >
                  Again
                </button>
                <button
                  onClick={() => void handleGrade(2)}
                  className="py-3 rounded-2xl bg-amber-500 text-white text-xs font-bold shadow"
                >
                  Hard
                </button>
                <button
                  onClick={() => void handleGrade(4)}
                  className="py-3 rounded-2xl bg-emerald-500 text-white text-xs font-bold shadow"
                >
                  Good
                </button>
                <button
                  onClick={() => void handleGrade(5)}
                  className="py-3 rounded-2xl bg-blue-500 text-white text-xs font-bold shadow"
                >
                  Easy
                </button>
              </div>
            )}
          </div>
          </div>,
          document.body
        )}
    </div>
  );
};
