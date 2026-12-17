import { useEffect, useRef, useState } from "react";
import { Send, Square, Sparkles, BookOpenCheck } from "lucide-react";
import MessageBubble from "./MessageBubble.jsx";

const SUGGESTED_QUESTIONS = [
  "What are the main concepts and definitions covered in these notes?",
  "List all key formulas and explain what each variable represents.",
  "What topics from these materials are most likely to appear on an exam?",
  "Compare the major theories or algorithms mentioned in the text.",
];

export default function ChatWindow({
  messages,
  isStreaming,
  hasReadyDocs,
  activeDoc,
  onSendMessage,
  onStopStreaming,
}) {
  const [input, setInput] = useState("");
  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  const submitQuestion = (text) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    onSendMessage(trimmed);
    setInput("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitQuestion(input);
    }
  };

  const handleInputResize = (e) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  return (
    <div className="flex flex-1 flex-col min-h-0">
      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto max-w-4xl space-y-6">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-400">
                <BookOpenCheck className="h-7 w-7" />
              </div>
              <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                {hasReadyDocs
                  ? "Ask anything about your study materials"
                  : "Upload your lecture notes to get started"}
              </h2>
              <p className="mt-2 max-w-lg text-sm text-slate-600 dark:text-slate-400">
                {hasReadyDocs
                  ? activeDoc
                    ? `Currently focusing on "${activeDoc.filename}". Every answer is strictly grounded in your notes with page citations.`
                    : "Searching across all your uploaded documents. Every answer includes inline page citations so you can verify quickly."
                  : "Drag and drop PDFs, DOCX handouts, or TXT notes into the sidebar. Once indexed, ask questions or use One-Click Study Actions above."}
              </p>

              {hasReadyDocs && (
                <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => submitQuestion(q)}
                      className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-left text-xs text-slate-700 shadow-sm transition-all hover:border-indigo-300 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
                    >
                      <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500" />
                      <span>{q}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            messages.map((msg) => <MessageBubble key={msg.id} message={msg} />)
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Composer Bar */}
      <div className="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(input);
          }}
          className="mx-auto max-w-4xl"
        >
          <div className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-slate-50 px-3 py-2 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:focus-within:border-indigo-400">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={handleInputResize}
              onKeyDown={handleKeyDown}
              placeholder={
                hasReadyDocs
                  ? activeDoc
                    ? `Ask a question about ${activeDoc.filename}...`
                    : "Ask a question about your uploaded notes..."
                  : "Upload a PDF, DOCX, or TXT file first..."
              }
              className="max-h-40 flex-1 resize-none bg-transparent py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white transition-colors hover:bg-rose-500"
                title="Stop generating"
                aria-label="Stop generating"
              >
                <Square className="h-4 w-4 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                title="Send question (Enter)"
                aria-label="Send question"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </div>
          <p className="mt-1.5 text-center text-[11px] text-slate-400 dark:text-slate-500">
            Answers are strictly grounded in your uploaded documents. Press{" "}
            <kbd className="rounded border border-slate-300 px-1 text-[10px] dark:border-slate-700">
              Enter
            </kbd>{" "}
            to send,{" "}
            <kbd className="rounded border border-slate-300 px-1 text-[10px] dark:border-slate-700">
              Shift + Enter
            </kbd>{" "}
            for a new line.
          </p>
        </form>
      </div>
    </div>
  );
}
