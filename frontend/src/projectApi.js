import { supabase } from "./lib/supabase.js";

const API_BASE_URL = (import.meta.env.VITE_API_URL || import.meta.env.VITE_BACKEND_URL || "https://briefready-backend-79s2.onrender.com").replace(/\/$/, "");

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
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  let payload = null;
  try { payload = await response.json(); } catch { /* 204/no body */ }
  if (!response.ok) {
    const detail = payload?.detail;
    const message = typeof detail === "string" ? detail : detail?.message || `Request failed (${response.status}).`;
    throw new ProjectApiError(message, response.status);
  }
  return payload;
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
export const deleteProject = (projectId) => request(`/projects/${projectId}`, { method: "DELETE" });
export const analyzeProject = (projectId) => request(`/projects/${projectId}/analyze`, {
  method: "POST",
  body: JSON.stringify({ persist: true, include_clarifications: true }),
});
export const saveBrief = (projectId, brief) => request(`/projects/${projectId}/brief`, {
  method: "PUT",
  body: JSON.stringify(brief),
});
export const saveClarifications = (projectId, questions) => request(`/projects/${projectId}/clarifications`, {
  method: "PUT",
  body: JSON.stringify({ questions }),
});

export { API_BASE_URL };

