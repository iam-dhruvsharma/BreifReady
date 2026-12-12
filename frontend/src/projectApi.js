import { createClient } from "@supabase/supabase-js";

const { VITE_API_URL, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY } = import.meta.env;
const baseUrl = (VITE_API_URL || "http://127.0.0.1:8765").replace(/\/+$/, "");

export const supabase = VITE_SUPABASE_URL && VITE_SUPABASE_PUBLISHABLE_KEY
  ? createClient(VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY)
  : null;

export async function projectRequest(path, { method = "GET", data, signal } = {}) {
  const { data: auth, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (!auth.session) throw new Error("Sign in again to access your projects.");

  const headers = { Authorization: "Bearer " + auth.session.access_token };
  if (data !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(baseUrl + path, { method, headers, signal, body: JSON.stringify(data) });
  if (response.status === 204) return;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = result?.detail;
    throw new Error(typeof detail === "string" ? detail : detail?.[0]?.msg || "Request failed (" + response.status + ").");
  }
  return result;
}

export async function listProjects(signal) {
  const projects = [];
  for (let offset = 0; ; offset += 50) {
    const page = await projectRequest("/projects?offset=" + offset, { signal });
    projects.push(...page);
    if (page.length < 50) return projects;
  }
}

export function toWorkspaceProject(record) {
  const brief = record.project_briefs;
  return {
    id: record.id,
    name: record.title,
    createdAt: record.created_at,
    updatedAt: record.created_at,
    request: record.original_request,
    client: "Client not specified",
    category: "Project",
    status: "Draft",
    progress: 0,
    analysis: record.requirements?.length ? record.requirements.map((finding) => ({
      id: finding.id,
      title: finding.description,
      detail: "",
      status: finding.status[0].toUpperCase() + finding.status.slice(1),
      evidence: finding.source_quote || "",
    })) : null,
    body: brief?.body || "",
    deliverables: brief?.checklist.map((item, index) => ({
      id: "saved-" + index,
      title: item.text,
      completed: item.checked,
      source: "custom",
    })) || [],
  };
}

export async function loadClarifications(projectId) {
  const { data, error } = await supabase
    .from("project_clarifications")
    .select("questions")
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) throw new Error("Could not load saved clarification questions. Please try again.");
  return data?.questions ?? null;
}

export async function saveClarifications(projectId, questions) {
  const { error } = await supabase
    .from("project_clarifications")
    .upsert({ project_id: projectId, questions }, { onConflict: "project_id" });
  if (error) throw new Error("Could not save clarification questions. Please try again.");
}
