import { supabase } from "./lib/supabase.js";

const API_BASE_URL = (import.meta.env.VITE_API_URL || import.meta.env.VITE_BACKEND_URL || "https://briefready-backend-79s2.onrender.com").replace(/\/$/, "");
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const ANALYSIS_REQUEST_TIMEOUT_MS = 75_000;

export class ProjectApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "ProjectApiError";
    this.status = status;
  }
}

async function accessToken() {
  if (!supabase) throw new ProjectApiError("Supabase authentication is not configured.");
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new ProjectApiError(error.message);
  const token = data.session?.access_token;
  if (!token) throw new ProjectApiError("Your session has expired. Please sign in again.", 401);
  return token;
}

async function request(path, options = {}) {
  const token = await accessToken();
  const { timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS, ...fetchOptions } = options;
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    ...(fetchOptions.headers || {}),
  };
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, { ...fetchOptions, headers, signal: controller.signal });
    let payload = null;
    try { payload = await response.json(); } catch { /* 204/no body */ }
    if (!response.ok) {
      const detail = payload?.detail;
      const message = typeof detail === "string" ? detail : detail?.message || `Request failed (${response.status}).`;
      throw new ProjectApiError(message, response.status);
    }
    return payload;
  } catch (error) {
    if (error?.name === "AbortError") {
      const message = path.includes("/analyze")
        ? "Analysis is taking longer than expected. The AI service may be waking up—please try again."
        : "The request took too long to respond. Please try again.";
      throw new ProjectApiError(message, 504);
    }
    throw error;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

export async function listProjects() {
  const projects = [];
  for (let offset = 0; ; offset += 50) {
    const page = await request(`/projects?offset=${offset}`);
    projects.push(...(page || []));
    if (!page || page.length < 50) return projects;
  }
}
export const createProject = (project) => request("/projects", { method: "POST", body: JSON.stringify(project) });
export const readProject = (projectId) => request(`/projects/${projectId}`);
// This backend contract has no DELETE route; the authenticated Supabase client applies project RLS.
export async function deleteProject(projectId) {
  if (!supabase) throw new ProjectApiError("Supabase authentication is not configured.");
  const { error } = await supabase.from("projects").delete().eq("id", projectId);
  if (error) throw new ProjectApiError(error.message);
}
export const analyzeProject = (projectId) => request(`/projects/${projectId}/analyze`, {
  method: "POST",
  // The primary analysis is enough to derive the follow-up questions in the UI.
  // Skipping the second sequential LLM call keeps the review screen responsive.
  timeoutMs: ANALYSIS_REQUEST_TIMEOUT_MS,
  body: JSON.stringify({ persist: true, include_clarifications: false }),
});
export const generateClarificationQuestions = (projectId, items) => request(`/projects/${projectId}/clarifications/questions`, {
  method: "POST",
  body: JSON.stringify({ items }),
});
export const resolveClarificationAnswers = (projectId, payload) => request(`/projects/${projectId}/clarifications/resolve`, {
  method: "POST",
  body: JSON.stringify(payload),
});
export const generateProjectBrief = (projectId, payload) => request(`/projects/${projectId}/brief/generate`, {
  method: "POST",
  body: JSON.stringify(payload),
});
export const saveRequirements = (projectId, items) => request(`/projects/${projectId}/requirements`, {
  method: "PUT",
  body: JSON.stringify({ items }),
});
export const saveBrief = (projectId, brief) => request(`/projects/${projectId}/brief`, {
  method: "PUT",
  body: JSON.stringify(brief),
});
export async function loadClarifications(projectId) {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("project_clarifications")
    .select("questions")
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) throw new ProjectApiError(error.message);
  return data?.questions || [];
}

// Clarifications are stored in their own RLS-protected table; the current backend exposes AI actions, not persistence routes.
export async function saveClarifications(projectId, questions) {
  if (!supabase) throw new ProjectApiError("Supabase authentication is not configured.");
  const { data, error } = await supabase
    .from("project_clarifications")
    .upsert({ project_id: projectId, questions }, { onConflict: "project_id" })
    .select("questions")
    .single();
  if (error) throw new ProjectApiError(error.message);
  return data;
}

export const askAssistant = (messages, context = {}) => request("/assistant/chat", {
  method: "POST",
  body: JSON.stringify({ messages, context }),
});

export { API_BASE_URL };

