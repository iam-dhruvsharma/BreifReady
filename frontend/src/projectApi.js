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
export async function deleteProject(projectId) {
  try {
    return await request(`/projects/${projectId}`, { method: "DELETE" });
  } catch (error) {
    if (![404, 405].includes(error.status) || !supabase) throw error;
    const { error: deleteError } = await supabase.from("projects").delete().eq("id", projectId);
    if (deleteError) throw new ProjectApiError(deleteError.message);
  }
}
export const analyzeProject = (projectId) => request(`/projects/${projectId}/analyze`, {
  method: "POST",
  body: JSON.stringify({ persist: true, include_clarifications: true }),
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

export async function saveClarifications(projectId, questions) {
  try {
    return await request(`/projects/${projectId}/clarifications`, {
      method: "PUT",
      body: JSON.stringify({ questions }),
    });
  } catch (error) {
    if (![404, 405].includes(error.status) || !supabase) throw error;
    const { error: saveError } = await supabase
      .from("project_clarifications")
      .upsert({ project_id: projectId, questions }, { onConflict: "project_id" });
    if (saveError) throw new ProjectApiError(saveError.message);
    return { questions };
  }
}

export { API_BASE_URL };

