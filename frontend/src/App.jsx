import { useEffect, useMemo, useRef, useState } from "react";
import { Menu, Moon, Sun, Trash2, Wifi, WifiOff } from "lucide-react";
import Sidebar from "./components/Sidebar.jsx";
import StudyActions from "./components/StudyActions.jsx";
import ChatWindow from "./components/ChatWindow.jsx";
import {
  deleteDocument,
  fetchDocuments,
  fetchHealth,
  runStudyAction,
  streamChat,
  uploadDocument,
} from "./api/client.js";

const ACTION_LABELS = {
  summarize: {
    userPrompt: "Summarize the selected study material.",
    badge: "Structured Summary",
  },
  short_qa: {
    userPrompt: "Generate 5 exam-style short-answer questions with model answers.",
    badge: "5 Short-Answer Questions",
  },
  mcq: {
    userPrompt: "Generate 5 multiple-choice questions with an answer key.",
    badge: "5 MCQs + Answer Key",
  },
  eli5: {
    userPrompt: "Explain the core concepts like I'm 5 using simple analogies.",
    badge: "Explain Like I'm 5",
  },
};

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem("study-chatbot-theme");
    if (saved) return saved === "dark";
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });

  const [documents, setDocuments] = useState([]);
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [deletingDocId, setDeletingDocId] = useState(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const [messages, setMessages] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeAction, setActiveAction] = useState(null);
  const [backendStatus, setBackendStatus] = useState("checking"); // checking | online | offline

  const abortRef = useRef(null);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
      localStorage.setItem("study-chatbot-theme", "dark");
    } else {
      root.classList.remove("dark");
      localStorage.setItem("study-chatbot-theme", "light");
    }
  }, [darkMode]);

  // Initial load: backend health + indexed documents
  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        await fetchHealth();
        if (mounted) setBackendStatus("online");
      } catch {
        if (mounted) setBackendStatus("offline");
      }

      try {
        const docs = await fetchDocuments();
        if (mounted) setDocuments(docs);
      } catch {
        // Handled via offline indicator
      }
    }

    init();
    return () => {
      mounted = false;
    };
  }, []);

  const readyDocs = useMemo(
    () => documents.filter((doc) => doc.status === "ready"),
    [documents]
  );

  const activeDoc = useMemo(
    () => readyDocs.find((doc) => doc.doc_id === selectedDocId) || null,
    [readyDocs, selectedDocId]
  );

  const handleUploadFiles = async (files) => {
    for (const file of files) {
      const tempId = `temp-${makeId()}`;
      const ext = file.name.split(".").pop()?.toLowerCase() || "file";

      setDocuments((prev) => [
        {
          doc_id: tempId,
          filename: file.name,
          file_type: ext,
          file_size: file.size,
          page_count: 0,
          chunk_count: 0,
          status: "processing",
          error_message: null,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);

      try {
        const created = await uploadDocument(file);
        setBackendStatus("online");
        setDocuments((prev) =>
          prev.map((d) => (d.doc_id === tempId ? created : d))
        );
      } catch (err) {
        setDocuments((prev) =>
          prev.map((d) =>
            d.doc_id === tempId
              ? {
                  ...d,
                  status: "error",
                  error_message: err.message || "Failed to process document.",
                }
              : d
          )
        );
      }
    }
  };

  const handleDeleteDoc = async (doc) => {
    // Local error entries don't exist on the server
    if (doc.status === "error" || String(doc.doc_id).startsWith("temp-")) {
      setDocuments((prev) => prev.filter((d) => d.doc_id !== doc.doc_id));
      return;
    }

    setDeletingDocId(doc.doc_id);
    try {
      await deleteDocument(doc.doc_id);
      setDocuments((prev) => prev.filter((d) => d.doc_id !== doc.doc_id));
      if (selectedDocId === doc.doc_id) {
        setSelectedDocId(null);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: "assistant",
          content: `Could not delete **${doc.filename}**: ${err.message}`,
          isError: true,
          sources: [],
        },
      ]);
    } finally {
      setDeletingDocId(null);
    }
  };

  const handleSendMessage = async (question) => {
    const userMsg = {
      id: makeId(),
      role: "user",
      content: question,
    };
    const assistantId = makeId();
    const assistantPlaceholder = {
      id: assistantId,
      role: "assistant",
      content: "",
      sources: [],
      isStreaming: true,
      isError: false,
    };

    const historyForApi = messages
      .filter((m) => !m.isError && m.content?.trim())
      .slice(-10)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChat({
        question,
        docId: selectedDocId,
        chatHistory: historyForApi,
        signal: controller.signal,
        onSources: (sources) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, sources } : m))
          );
        },
        onToken: (token) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: (m.content || "") + token }
                : m
            )
          );
        },
        onDone: (sources) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    sources: sources?.length ? sources : m.sources,
                    isStreaming: false,
                  }
                : m
            )
          );
        },
        onError: (errMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: errMsg,
                    isStreaming: false,
                    isError: true,
                  }
                : m
            )
          );
        },
      });
    } catch (err) {
      if (err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: m.content || "_Generation stopped._",
                  isStreaming: false,
                }
              : m
          )
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: err.message || "Unable to reach the backend server.",
                  isStreaming: false,
                  isError: true,
                }
              : m
          )
        );
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId && m.isStreaming ? { ...m, isStreaming: false } : m
        )
      );
    }
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
  };

  const handleStudyAction = async (actionId) => {
    if (isStreaming || activeAction) return;

    const meta = ACTION_LABELS[actionId] || {
      userPrompt: `Run ${actionId}`,
      badge: actionId,
    };
    const scopeSuffix = activeDoc
      ? ` (${activeDoc.filename})`
      : " (All Uploaded Materials)";

    const userMsg = {
      id: makeId(),
      role: "user",
      content: `${meta.userPrompt}${scopeSuffix}`,
    };
    const assistantId = makeId();

    setMessages((prev) => [
      ...prev,
      userMsg,
      {
        id: assistantId,
        role: "assistant",
        content: "",
        badge: meta.badge,
        sources: [],
        isStreaming: true,
        isError: false,
      },
    ]);
    setActiveAction(actionId);

    try {
      const result = await runStudyAction({
        docId: selectedDocId,
        action: actionId,
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: result.content,
                sources: result.sources || [],
                isStreaming: false,
              }
            : m
        )
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: err.message || "Study action failed.",
                isStreaming: false,
                isError: true,
              }
            : m
        )
      );
    } finally {
      setActiveAction(null);
    }
  };

  const handleClearChat = () => {
    abortRef.current?.abort();
    setMessages([]);
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Left Document Sidebar */}
      <Sidebar
        documents={documents}
        selectedDocId={selectedDocId}
        onSelectDoc={setSelectedDocId}
        onUploadFiles={handleUploadFiles}
        onDeleteDoc={handleDeleteDoc}
        deletingDocId={deletingDocId}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* Main Workspace */}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Top Navbar */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
              aria-label="Open study materials sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                College Study Material Chatbot
              </h2>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {activeDoc
                  ? `Filtered to: ${activeDoc.filename}`
                  : `${readyDocs.length} ${readyDocs.length === 1 ? "document" : "documents"} indexed`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* API Connection Indicator */}
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                backendStatus === "online"
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : backendStatus === "offline"
                  ? "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              {backendStatus === "offline" ? (
                <WifiOff className="h-3 w-3" />
              ) : (
                <Wifi className="h-3 w-3" />
              )}
              <span>
                {backendStatus === "online"
                  ? "API Connected"
                  : backendStatus === "offline"
                  ? "API Offline"
                  : "Connecting..."}
              </span>
            </span>

            {/* Clear Chat */}
            <button
              type="button"
              onClick={handleClearChat}
              disabled={messages.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Clear conversation"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Clear Chat</span>
            </button>

            {/* Dark / Light Mode Toggle */}
            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              aria-label="Toggle theme"
            >
              {darkMode ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* One-Click Study Actions Strip */}
        <StudyActions
          hasReadyDocs={readyDocs.length > 0}
          activeDoc={activeDoc}
          activeAction={activeAction}
          isBusy={isStreaming || Boolean(activeAction)}
          onTriggerAction={handleStudyAction}
        />

        {/* Chat Area */}
        <ChatWindow
          messages={messages}
          isStreaming={isStreaming || Boolean(activeAction)}
          hasReadyDocs={readyDocs.length > 0}
          activeDoc={activeDoc}
          onSendMessage={handleSendMessage}
          onStopStreaming={handleStopStreaming}
        />
      </main>
    </div>
  );
}
