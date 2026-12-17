import {
  BookOpen,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  FileText,
  Layers,
  X,
} from "lucide-react";
import FileUploader from "./FileUploader.jsx";

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function StatusBadge({ status }) {
  if (status === "processing") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
        <Loader2 className="h-2.5 w-2.5 animate-spin" />
        Processing
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
        <AlertCircle className="h-2.5 w-2.5" />
        Error
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
      <CheckCircle2 className="h-2.5 w-2.5" />
      Ready
    </span>
  );
}

export default function Sidebar({
  documents,
  selectedDocId,
  onSelectDoc,
  onUploadFiles,
  onDeleteDoc,
  deletingDocId,
  isOpenMobile,
  onCloseMobile,
}) {
  const readyCount = documents.filter((d) => d.status === "ready").length;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              StudyMaterial AI
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Grounded RAG Study Tutor
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Upload Dropzone */}
      <div className="border-b border-slate-200 p-4 dark:border-slate-800">
        <FileUploader onFilesSelected={onUploadFiles} />
      </div>

      {/* Scope Filter + Document List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Study Library ({readyCount})
          </span>
          {selectedDocId && (
            <button
              type="button"
              onClick={() => onSelectDoc(null)}
              className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              Show all
            </button>
          )}
        </div>

        {/* All Documents Scope Button */}
        <button
          type="button"
          onClick={() => {
            onSelectDoc(null);
            onCloseMobile?.();
          }}
          className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors ${
            selectedDocId === null
              ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
          }`}
        >
          <span className="flex items-center gap-2">
            <Layers className="h-4 w-4 shrink-0" />
            <span>All Uploaded Materials</span>
          </span>
          <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {readyCount}
          </span>
        </button>

        {/* Uploaded Documents */}
        {documents.length === 0 ? (
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-5 text-center dark:border-slate-800 dark:bg-slate-950/40">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              No study materials yet
            </p>
            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
              Upload lecture PDFs, DOCX handouts, or TXT notes above to start.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {documents.map((doc) => {
              const isSelected = selectedDocId === doc.doc_id;
              const isReady = doc.status === "ready";
              const isError = doc.status === "error";
              const isDeleting = deletingDocId === doc.doc_id;

              return (
                <li
                  key={doc.doc_id}
                  className={`group rounded-xl border p-2.5 transition-all ${
                    isSelected
                      ? "border-indigo-300 bg-indigo-50/70 shadow-sm dark:border-indigo-700 dark:bg-indigo-950/40"
                      : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      disabled={!isReady}
                      onClick={() => {
                        if (isReady) {
                          onSelectDoc(isSelected ? null : doc.doc_id);
                          onCloseMobile?.();
                        }
                      }}
                      className={`flex min-w-0 flex-1 items-start gap-2 text-left ${
                        isReady ? "cursor-pointer" : "cursor-default"
                      }`}
                    >
                      <FileText
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          isSelected
                            ? "text-indigo-600 dark:text-indigo-400"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100"
                          title={doc.filename}
                        >
                          {doc.filename}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={doc.status} />
                          <span className="text-[10px] uppercase text-slate-400 dark:text-slate-500">
                            {doc.file_type} • {formatBytes(doc.file_size)}
                          </span>
                        </div>
                        {isReady && (
                          <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                            {doc.page_count} {doc.page_count === 1 ? "page" : "pages"} •{" "}
                            {doc.chunk_count} chunks
                          </p>
                        )}
                        {isError && doc.error_message && (
                          <p className="mt-1 text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                            {doc.error_message}
                          </p>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteDoc(doc)}
                      disabled={isDeleting || doc.status === "processing"}
                      className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                      title={isError ? "Dismiss" : "Delete document"}
                      aria-label={`Remove ${doc.filename}`}
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Footer Hint */}
      <div className="border-t border-slate-200 px-4 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Click any <span className="font-medium text-emerald-600 dark:text-emerald-400">Ready</span>{" "}
        document to filter Q&amp;A and study actions to that file.
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden w-80 shrink-0 lg:block">{sidebarContent}</aside>

      {/* Mobile Drawer Overlay */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-80 max-w-[85vw] h-full shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
