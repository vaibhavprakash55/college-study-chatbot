import { useState } from "react";
import {
  FileText,
  HelpCircle,
  ListChecks,
  Lightbulb,
  GraduationCap,
  Loader2,
} from "lucide-react";

const EXAM_MODES = [
  {
    id: "short_qa",
    label: "5 Short-Answer Qs",
    icon: HelpCircle,
    description: "Exam-style questions with model answers",
  },
  {
    id: "mcq",
    label: "5 MCQs + Answer Key",
    icon: ListChecks,
    description: "Practice quiz with answer key & explanations",
  },
  {
    id: "eli5",
    label: "Explain Like I'm 5",
    icon: Lightbulb,
    description: "Simple intuition & analogies from your notes",
  },
];

export default function StudyActions({
  hasReadyDocs,
  activeDoc,
  activeAction,
  isBusy,
  onTriggerAction,
}) {
  const [showExamPrep, setShowExamPrep] = useState(true);
  const scopeText = activeDoc ? activeDoc.filename : "All Ready Notes";

  return (
    <div className="border-b border-slate-200 bg-white/80 px-4 py-2.5 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/70">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Primary Summarize Action */}
          <button
            type="button"
            disabled={!hasReadyDocs || isBusy}
            onClick={() => onTriggerAction("summarize")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            title="Generate Key Concepts, Definitions, Formulas, and Takeaways"
          >
            {activeAction === "summarize" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            <span>Summarize</span>
          </button>

          {/* Exam Prep Mode Toggle */}
          <button
            type="button"
            onClick={() => setShowExamPrep((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              showExamPrep
                ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <GraduationCap className="h-3.5 w-3.5" />
            <span>Exam Prep</span>
          </button>

          {/* Exam Prep Quick Buttons */}
          {showExamPrep && (
            <div className="flex flex-wrap items-center gap-1.5">
              {EXAM_MODES.map((mode) => {
                const Icon = mode.icon;
                const isLoading = activeAction === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    disabled={!hasReadyDocs || isBusy}
                    onClick={() => onTriggerAction(mode.id)}
                    title={mode.description}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/70 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-indigo-600 dark:hover:bg-indigo-950/50 dark:hover:text-indigo-300"
                  >
                    {isLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                    ) : (
                      <Icon className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                    )}
                    <span>{mode.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Scope Indicator Pill */}
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Scope:</span>
          <span
            className="max-w-[180px] truncate rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
            title={scopeText}
          >
            {scopeText}
          </span>
        </div>
      </div>
    </div>
  );
}
