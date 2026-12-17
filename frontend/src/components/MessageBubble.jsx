import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import {
  Bot,
  User,
  Copy,
  Check,
  BookMarked,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
} from "lucide-react";

function CodeBlock({ inline, className, children, ...props }) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || "");
  const codeText = String(children).replace(/\n$/, "");

  if (inline) {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="group relative my-3 overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-[11px] text-slate-400">
        <span className="font-mono uppercase">{match ? match[1] : "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-xs leading-relaxed">
        <code className={className} {...props}>
          {children}
        </code>
      </pre>
    </div>
  );
}

export default function MessageBubble({ message }) {
  const [copied, setCopied] = useState(false);
  const [showSnippets, setShowSnippets] = useState(false);

  const isUser = message.role === "user";
  const sources = message.sources || [];

  const handleCopyMessage = async () => {
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end gap-3">
        <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-2.5 text-sm text-white shadow-sm">
          <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
        </div>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
          <User className="h-4 w-4" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm ${
          message.isError
            ? "bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-400"
            : "bg-slate-900 text-white dark:bg-indigo-500"
        }`}
      >
        {message.isError ? (
          <AlertTriangle className="h-4 w-4" />
        ) : (
          <Bot className="h-4 w-4" />
        )}
      </div>

      <div className="min-w-0 flex-1 max-w-[90%] sm:max-w-[85%]">
        <div
          className={`rounded-2xl rounded-tl-sm border px-4 py-3 shadow-sm ${
            message.isError
              ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
              : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          }`}
        >
          {message.badge && (
            <div className="mb-2 inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              {message.badge}
            </div>
          )}

          {message.content ? (
            <div className="study-markdown">
              <ReactMarkdown
                remarkPlugins={[remarkGfm, remarkMath]}
                rehypePlugins={[rehypeKatex, rehypeHighlight]}
                components={{
                  code: CodeBlock,
                }}
              >
                {message.content}
              </ReactMarkdown>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 py-1 text-xs text-slate-400 dark:text-slate-500">
              <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500 [animation-delay:-0.3s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500 [animation-delay:-0.15s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-500" />
              <span className="ml-1">Searching your notes...</span>
            </div>
          )}

          {message.isStreaming && message.content && (
            <span className="ml-1 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-indigo-500 align-middle" />
          )}

          {/* Sources Cited Section */}
          {sources.length > 0 && !message.isError && (
            <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <BookMarked className="h-3 w-3 text-indigo-500" />
                    Sources:
                  </span>
                  {sources.map((src, idx) => (
                    <span
                      key={`${src.filename}-${src.page}-${idx}`}
                      className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {src.filename}, p. {src.page}
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowSnippets((prev) => !prev)}
                  className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <span>{showSnippets ? "Hide excerpts" : "View excerpts"}</span>
                  {showSnippets ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              </div>

              {showSnippets && (
                <div className="mt-2 space-y-1.5">
                  {sources.map((src, idx) => (
                    <div
                      key={`snippet-${src.filename}-${src.page}-${idx}`}
                      className="rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        [{src.filename}, p. {src.page}]
                      </span>{" "}
                      {src.snippet}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Message Actions Footer */}
        {message.content && !message.isStreaming && (
          <div className="mt-1 flex items-center gap-2 px-1">
            <button
              type="button"
              onClick={handleCopyMessage}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy answer</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
