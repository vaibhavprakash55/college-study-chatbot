const rawBaseUrl = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, "");

async function parseErrorResponse(response) {
  try {
    const data = await response.json();
    if (data?.detail) return String(data.detail);
    if (data?.error) return String(data.error);
  } catch {
    // Fall back to status text if response isn't JSON
  }
  return `Request failed with status ${response.status}`;
}

export async function fetchHealth() {
  const res = await fetch(`${API_BASE_URL}/health`);
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }
  return res.json();
}

export async function fetchDocuments() {
  const res = await fetch(`${API_BASE_URL}/api/documents`);
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }
  return res.json();
}

export async function uploadDocument(file) {
  const formData = new FormData();
  formData.append("files", file);

  const res = await fetch(`${API_BASE_URL}/api/upload`, {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }

  const data = await res.json();
  if (data.errors?.length && !data.documents?.length) {
    throw new Error(data.errors[0].error || "Upload failed");
  }
  return data.documents?.[0] || data;
}

export async function deleteDocument(docId) {
  const res = await fetch(`${API_BASE_URL}/api/documents/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }
  return res.json();
}

export async function runStudyAction({ docId, action }) {
  const res = await fetch(`${API_BASE_URL}/api/study-action`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      doc_id: docId || null,
      action,
    }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }
  return res.json();
}

/**
 * Stream chat completions over SSE (`POST /api/chat`).
 */
export async function streamChat({
  question,
  docId,
  chatHistory,
  signal,
  onSources,
  onToken,
  onDone,
  onError,
}) {
  const res = await fetch(`${API_BASE_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question,
      doc_id: docId || null,
      chat_history: chatHistory,
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }

  if (!res.body) {
    throw new Error("Streaming is not supported by this browser.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const processFrame = (frameText) => {
    const lines = frameText.split("\n");
    let eventName = "message";
    const dataLines = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (!dataLines.length) return;
    let payload;
    try {
      payload = JSON.parse(dataLines.join("\n"));
    } catch {
      return;
    }

    if (eventName === "sources") {
      onSources?.(payload.sources || []);
    } else if (eventName === "token") {
      onToken?.(payload.content || "");
    } else if (eventName === "done") {
      onDone?.(payload.sources || []);
    } else if (eventName === "error") {
      onError?.(payload.error || "An error occurred while generating the answer.");
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    const frames = buffer.split("\n\n");
    buffer = frames.pop() || "";

    for (const frame of frames) {
      if (frame.trim()) {
        processFrame(frame);
      }
    }
  }

  if (buffer.trim()) {
    processFrame(buffer);
  }
}
