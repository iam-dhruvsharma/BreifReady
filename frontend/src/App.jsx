import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EntryExperience from "./EntryExperience.jsx";
import { applySignupAuthStateEvent, createSignupFlow } from "./signupResponse.js";
import { questionsForAnalysisStart } from "./questionState.js";
import { AuroraBackground } from "./components/ui/aurora-background.jsx";
import { isSupabaseConfigured, supabase } from "./lib/supabase.js";
import {
  analyzeProject,
  generateProjectBrief as generateRemoteBrief,
  resolveClarificationAnswers,
  createProject as createRemoteProject,
  deleteProject as deleteRemoteProject,
  loadClarifications,
  listProjects,
  readProject,
  saveRequirements,
  saveBrief as saveRemoteBrief,
  saveClarifications,
  askAssistant,
} from "./projectApi.js";
import {
  AlertCircle, ArrowLeft, ArrowRight, ArrowUpRight, Bell,
  Bot, Check, CheckCheck, ChevronDown, CircleHelp, ClipboardList,
  FileCheck2, FileText, FolderKanban, LayoutDashboard,
  LoaderCircle, Menu, MessageCircle, MoreHorizontal, PanelLeftClose, PanelLeftOpen,
  Plus, Search, Send, Settings, ShieldCheck, Sparkles, UserRound, X
} from "lucide-react";

const SETTINGS_STORAGE_KEY = "briefready-settings";
const ANALYSIS_STATUSES = ["Confirmed", "Unclear", "Missing"];
const BRIEF_FORMAT_OPTIONS = ["Detailed", "Executive summary"];

const EMPTY_BRIEF_DATA = {
  description: "", objectives: [], scope: [], deliverables: [], timeline: "", budget: "",
  resources: [], constraints: [], targetAudience: "", platform: "", technicalRequirements: [],
};

const VAGUE_EXAMPLE = {
  projectName: "Business Website Development",
  clientName: "Rahul Mehta",
  request: "Hi, I need a website for my business. I want it to look modern and professional, something that attracts customers. It should have information about my business and the services we provide. Maybe include some contact options too. I need it done soon, preferably within a few weeks. Let me know what you can do and how much it would cost.",
};

const DETAILED_EXAMPLE = {
  projectName: "UrbanNest Real Estate Website",
  clientName: "Ananya Kapoor",
  request: `Hello, I am looking to develop a professional website for my real estate agency, UrbanNest Properties. The main purpose of the website is to showcase our available residential and commercial properties and help potential buyers and tenants contact our team.

Here are the project requirements:

1. Website Structure
- Home page with a banner, featured properties and an introduction to our agency.
- About Us page describing our company and team.
- Property Listings page displaying available properties.
- Individual Property Details pages with images, descriptions, pricing and location.
- Contact Us page with a contact form, phone number, email and office address.

2. Functional Requirements
- Users should be able to search properties by location, property type and price range.
- Each property should have an image gallery.
- Users should be able to submit enquiries through a contact form.
- The website should be responsive and work properly on mobile, tablet and desktop.
- Our team should be able to add, edit and remove property listings through an admin panel.

3. Design Preferences
I prefer a clean, modern and minimal design. The primary colours should be navy blue, white and light grey. The website should look professional and easy to navigate. I will share our logo and a few reference websites before the design stage.

4. Deliverables
- Complete responsive website.
- Home, About Us, Property Listings, Property Details and Contact pages.
- Property search and filtering functionality.
- Admin panel for property management.
- Contact enquiry form.
- Basic on-page SEO setup.
- Testing across major browsers and mobile devices.
- Final source code and deployment to our hosting account.

5. Timeline
The project should begin on 5 January 2027.
- First design draft: 12 January 2027.
- Functional website prototype: 25 January 2027.
- Testing and revisions: 26–30 January 2027.
- Final delivery: 5 February 2027.

6. Budget and Payment
The total project budget is ₹45,000.
- 30% advance payment before work begins.
- 40% after approval of the functional prototype.
- 30% after final delivery and handover.

7. Additional Information
I will provide the company logo, property photographs, property descriptions and hosting credentials. The website should be developed using a technology stack that is suitable for future expansion. Please suggest the technology stack before development begins.

Please share the project plan and let me know if any additional information is required before we proceed.`,
};

function toUiFinding(item, index) {
  const status = String(item.status || "missing").toLowerCase();
  return {
    id: item.id ?? `finding-${index}`,
    title: item.description || "Requirement",
    detail: item.description || "No additional detail was returned.",
    status: status.charAt(0).toUpperCase() + status.slice(1),
    evidence: item.source_quote || "",
  };
}

function toBackendFindings(findings) {
  return findings.map((finding) => {
    const status = String(finding.status || "").toLowerCase();
    if (!ANALYSIS_STATUSES.some((label) => label.toLowerCase() === status) || !finding.title?.trim() || finding.title.trim().length > 2000) {
      throw new Error("A requirement is not in a format the backend can process.");
    }
    const sourceQuote = status === "missing" ? null : finding.evidence?.trim();
    if (status !== "missing" && (!sourceQuote || sourceQuote.length > 6000)) {
      throw new Error("A confirmed or unclear requirement is missing a valid source quote.");
    }
    return { description: finding.title.trim(), status, source_quote: sourceQuote || null };
  });
}

function toBackendAnswers(questions) {
  return questions.map((question) => {
    const questionId = String(question.id || "");
    const questionText = String(question.text || "").trim();
    const answerText = String(question.answer || "").trim();
    if (!questionId || questionId.length > 64 || questionText.length > 1000 || answerText.length > 5000) {
      throw new Error("A clarification question or answer exceeds the backend's supported length, or its identifier is invalid.");
    }
    return { question_id: questionId, question: questionText, answer: answerText };
  });
}

function readAiProvider(payload) {
  if (!payload || !["ai", "mock", "mock_fallback"].includes(payload.provider_used)) {
    throw new Error("The backend response is missing valid AI provider information.");
  }
  if ((payload.provider_used === "mock_fallback") !== Boolean(payload.fallback_reason)) {
    throw new Error("The backend returned inconsistent AI provider information.");
  }
  const notice = payload.provider_used === "ai"
    ? "Generated by the configured backend AI provider."
    : payload.provider_used === "mock"
      ? "Mock engine output — this is not real AI inference."
      : `Mock fallback output — this is not real AI inference. ${payload.fallback_reason}`;
  return { provider: payload.provider_used, fallbackReason: payload.fallback_reason || null, notice: { text: notice } };
}

function renderMarkdownToSafeHtml(markdown) {
  const output = [];
  let list = [];
  const inline = (value) => escapeHtml(value).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const flushList = () => {
    if (list.length) output.push(`<ul>${list.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`);
    list = [];
  };
  for (const rawLine of String(markdown || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) { flushList(); continue; }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushList();
      const level = Math.min(heading[1].length + 1, 4);
      output.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (/^[-*]\s+/.test(line)) list.push(line.replace(/^[-*]\s+/, ""));
    else { flushList(); output.push(`<p>${inline(line)}</p>`); }
  }
  flushList();
  return output.join("");
}

function mergeGeneratedBriefIntoHtml(html, markdown) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  parsed.body.querySelectorAll("[data-ai-generated-brief]").forEach((section) => section.remove());
  const section = parsed.createElement("section");
  section.setAttribute("data-ai-generated-brief", "true");
  section.innerHTML = `<h2>AI-Generated Brief Draft</h2>${renderMarkdownToSafeHtml(markdown)}`;
  const signoff = parsed.body.querySelector(".document-signoff");
  if (signoff) signoff.before(section);
  else parsed.body.append(section);
  return sanitizeDocumentHtml(parsed.body.innerHTML);
}

function readDocumentDeliverables(html, fallback) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const list = parsed.querySelector('[data-document-list="deliverables"]');
  if (!list) return fallback;
  return Array.from(list.querySelectorAll(":scope > li")).map((item, index) => ({
    id: item.getAttribute("data-deliverable-id") || `edited-deliverable-${Date.now()}-${index}`,
    title: item.querySelector("[data-deliverable-title]")?.textContent?.trim() || item.textContent.replace(/\s+/g, " ").trim(),
    completed: Boolean(item.querySelector('input[type="checkbox"]')?.checked),
    source: item.getAttribute("data-deliverable-source") || "custom",
  })).filter((item) => item.title);
}

function toUiQuestion(item, index) {
  return {
    id: item.id || `analysis-question-${index}`,
    sourceFindingId: item.target || "",
    source: "analysis",
    text: item.question || "Please clarify this requirement.",
    sourceFindingTitle: item.target || "",
    category: getQuestionCategory({ title: item.target || item.question, detail: item.question || "" }),
    rationale: item.target || "Generated from the project analysis.",
    answer: "",
    responseStatus: "Pending",
    sent: false,
  };
}

function backendProjectToUi(project) {
  const requirements = Array.isArray(project.requirements) ? project.requirements : [];
  const savedBrief = project.project_briefs || null;
  const savedClarifications = project.project_clarifications?.questions;
  const legacyOverview = "No project overview was returned by the available analysis.";
  const savedBody = typeof savedBrief?.body === "string" ? savedBrief.body : "";
  const initialBody = typeof savedBrief?.initial_body === "string" && savedBrief.initial_body.trim()
    ? savedBrief.initial_body
    : savedBody;
  const finalBody = typeof savedBrief?.final_body === "string" && savedBrief.final_body.trim()
    ? savedBrief.final_body
    : savedBody;
  const fallbackOverview = projectOverviewFallback({ request: project.original_request });
  const repair = (body) => body.includes(legacyOverview) && fallbackOverview
    ? body.replaceAll(legacyOverview, fallbackOverview)
    : body;
  const repairedInitialBody = repair(initialBody);
  const repairedFinalBody = repair(finalBody);
  const initialChecklist = Array.isArray(savedBrief?.initial_checklist) && savedBrief.initial_checklist.length
    ? savedBrief.initial_checklist
    : (Array.isArray(savedBrief?.checklist) ? savedBrief.checklist : []);
  const finalChecklist = Array.isArray(savedBrief?.final_checklist) && savedBrief.final_checklist.length
    ? savedBrief.final_checklist
    : (Array.isArray(savedBrief?.checklist) ? savedBrief.checklist : []);
  const uiFindings = requirements.map(toUiFinding);
  const toUiDeliverables = (items) => items.map((item, index) => ({ id: `saved-${index}`, title: item.text || "", completed: Boolean(item.checked), source: "custom" }));
  return {
    id: project.id,
    remote: true,
    name: project.title,
    client: "Client not specified",
    status: "Draft",
    updated: "Recently",
    createdAt: project.created_at,
    updatedAt: project.created_at,
    progress: 0,
    category: "Saved brief",
    request: project.original_request,
    analysis: requirements.length ? uiFindings : null,
    briefData: null,
    initialDraft: repairedInitialBody ? {
      html: repairedInitialBody,
      createdAt: project.created_at,
      data: {
        projectName: project.title,
        clientName: "Client not specified",
        overview: fallbackOverview,
        objectives: [],
        scope: [],
        deliverables: toUiDeliverables(initialChecklist),
        requirements: uiFindings,
        timeline: "",
        budget: "",
      },
    } : null,
    finalDraft: repairedFinalBody ? { html: repairedFinalBody, createdAt: project.created_at } : null,
    deliverables: finalChecklist.length
      ? toUiDeliverables(finalChecklist)
      : [],
    questions: Array.isArray(savedClarifications) ? savedClarifications : [],
    analysisStatus: requirements.length ? "complete" : "pending",
    briefStatus: savedBrief ? "Ready for Review" : "Draft",
  };
}

function projectSummaryToUi(summary) {
  const createdAt = summary.created_at || new Date().toISOString();
  return {
    id: summary.id,
    remote: true,
    summaryOnly: true,
    name: summary.title || "Untitled brief",
    client: "Client not specified",
    status: "Draft",
    updated: "Recently",
    createdAt,
    updatedAt: createdAt,
    progress: 0,
    category: "Saved brief",
    request: "",
    analysis: null,
    briefData: null,
    initialDraft: null,
    finalDraft: null,
    deliverables: [],
    questions: [],
    analysisStatus: "pending",
    briefStatus: "Draft",
  };
}

function getQuestionCategory(finding) {
  const text = `${finding.title} ${finding.detail}`.toLowerCase();
  if (/timeline|deadline|launch|schedule|date/.test(text)) return "Timeline";
  if (/budget|cost|price|fee|spend/.test(text)) return "Budget";
  if (/design|brand|visual|style|colour|color|layout/.test(text)) return "Design";
  if (/content|copy|text|image|photo|product description/.test(text)) return "Content";
  if (/technical|platform|hosting|integration|security|responsive|browser|technology/.test(text)) return "Technical Requirements";
  return "Functionality";
}

function questionsFromFindings(findings) {
  return findings
    .filter((finding) => finding.status === "Unclear" || finding.status === "Missing")
    .map((finding) => ({
      id: `analysis-${finding.id}`,
      sourceFindingId: finding.id,
      source: "analysis",
      text: `Could you share more details about ${finding.title.toLowerCase()}?`,
      sourceFindingTitle: finding.title,
      category: getQuestionCategory(finding),
      rationale: finding.detail,
      answer: "",
      responseStatus: "Pending",
      sent: false,
    }));
}

function hasQuestionAnswer(question) {
  return Boolean(question.text?.trim() && question.answer?.trim());
}

const QUESTION_RESPONSE_STATUSES = ["Pending", "Answered", "Needs Further Clarification"];

function getQuestionStatus(question) {
  if (question.responseStatus === "Needs Further Clarification") return question.responseStatus;
  if (question.responseStatus === "Answered") return hasQuestionAnswer(question) ? "Answered" : "Pending";
  return question.responseStatus === "Pending" ? "Pending" : hasQuestionAnswer(question) ? "Answered" : "Pending";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function documentList(items, emptyMessage = "Not provided in the available project data.") {
  return items.length
    ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
    : `<p class="document-muted">${escapeHtml(emptyMessage)}</p>`;
}

function requirementDocumentList(findings, statuses, preferences = {}) {
  const showStatuses = preferences.showRequirementStatuses !== false;
  const showSourceQuotes = preferences.showSourceQuotes !== false;
  const items = findings.filter((finding) => statuses.includes(finding.status));
  return items.length
    ? `<div class="document-requirements">${items.map((finding) => `<div class="document-requirement" data-finding-id="${escapeHtml(finding.id)}">
        <strong><span data-finding-title>${escapeHtml(finding.title)}</span> ${showStatuses ? `<span class="document-status" data-finding-status>${escapeHtml(finding.status)}</span>` : ""}</strong>
        <p data-finding-detail>${escapeHtml(finding.detail)}</p>
        ${showSourceQuotes && finding.evidence ? `<blockquote data-finding-evidence>${escapeHtml(finding.evidence)}</blockquote>` : ""}
      </div>`).join("")}</div>`
    : `<p class="document-muted">No ${statuses.map((status) => status.toLowerCase()).join(" or ")} requirements were returned by the analysis.</p>`;
}

function questionDocumentList(questions, { includeAnswers = false, includeCustom = true, readOnly = false } = {}) {
  const visibleQuestions = (includeCustom ? questions : questions.filter((question) => question.source === "analysis"))
    .filter((question) => !readOnly || question.text?.trim());
  return visibleQuestions.length
    ? `<div class="document-question-list" data-question-list>${visibleQuestions.map((question, index) => `<div class="document-question" data-question-id="${escapeHtml(question.id)}"${readOnly ? ' data-document-fixed="true" contenteditable="false"' : ""}>
        <strong>Question ${String(index + 1).padStart(2, "0")} · ${escapeHtml(question.category || "Functionality")}${question.source === "custom" ? " · Custom" : ""}</strong>
        <p data-question-text>${escapeHtml(question.text || "Question not written yet.")}</p>
        <p class="document-muted">Related requirement: ${escapeHtml(question.sourceFindingTitle || "Custom question")}</p>
        <p class="document-muted">Why this needs to be asked: <span data-question-rationale>${escapeHtml(question.rationale || "Reason not provided.")}</span></p>
        ${includeAnswers ? `<p><strong>Response status:</strong> <span data-question-status>${escapeHtml(getQuestionStatus(question))}</span></p>
        <p><strong>Client answer:</strong></p><p data-question-answer>${escapeHtml(question.answer || "No client response recorded yet.")}</p>` : ""}
      </div>`).join("")}</div>`
    : `<p class="document-muted">No clarification questions were generated from the available analysis.</p>`;
}

function getConfirmedAnalysisValue(requirements, pattern) {
  const finding = requirements.find((item) => item.status === "Confirmed" && pattern.test(`${item.title} ${item.detail}`));
  return finding?.evidence?.trim() || "";
}

function getAnsweredCategoryResponse(questions, category) {
  return questions.find((question) => question.category === category && getQuestionStatus(question) === "Answered");
}

function getCategoryResponse(questions, category) {
  return questions.find((question) => question.category === category && hasQuestionAnswer(question));
}

function getUnclearAnalysisEvidence(requirements, pattern) {
  const finding = requirements.find((item) => item.status !== "Confirmed" && pattern.test(`${item.title} ${item.detail}`));
  return finding?.evidence?.trim() || "";
}

function missingBriefFields(briefData, requirements, questions = []) {
  const missing = [];
  if (!briefData.description?.trim()) missing.push("A project overview has not been returned by the analysis.");
  if (!briefData.objectives?.length) missing.push("Project objectives have not been provided or confirmed.");
  if (!briefData.scope?.length && !requirements.some((finding) => finding.status === "Confirmed")) missing.push("Scope of work has not been provided or confirmed.");
  if (!briefData.deliverables?.length) missing.push("Expected deliverables have not been provided or confirmed.");
  if (!briefData.targetAudience?.trim()) missing.push("Target audience has not been specified.");
  if (!briefData.platform?.trim()) missing.push("Target platform has not been specified.");
  if (!briefData.technicalRequirements?.length) missing.push("Technical requirements have not been specified.");
  if (!briefData.timeline?.trim() && !getConfirmedAnalysisValue(requirements, /timeline|deadline|launch|schedule|date/i) && !getUnclearAnalysisEvidence(requirements, /timeline|deadline|launch|schedule|date/i) && !getAnsweredCategoryResponse(questions, "Timeline")) missing.push("Timeline or deadline was not provided.");
  if (!briefData.budget?.trim() && !getConfirmedAnalysisValue(requirements, /budget|cost|price|fee|spend/i) && !getAnsweredCategoryResponse(questions, "Budget")) missing.push("Budget or commercial details were not provided.");
  return missing;
}

function unresolvedDocumentItems(requirements, questions, briefData) {
  const items = requirements
    .filter((finding) => finding.status !== "Confirmed")
    .map((finding) => `<li data-live-finding-id="${escapeHtml(finding.id)}"><strong>${escapeHtml(finding.title)}</strong> — ${escapeHtml(finding.detail)}</li>`);
  questions.filter((question) => getQuestionStatus(question) !== "Answered").forEach((question) => {
    items.push(`<li data-live-question-id="${escapeHtml(question.id)}"><strong>${escapeHtml(question.text || "Question not written yet.")}</strong> — ${escapeHtml(getQuestionStatus(question))}</li>`);
  });
  missingBriefFields(briefData, requirements, questions).forEach((item) => {
    const field = /overview/i.test(item) ? "overview"
      : /objectives/i.test(item) ? "objectives"
        : /scope of work/i.test(item) ? "scope"
          : /deliverables/i.test(item) ? "deliverables"
            : /target audience/i.test(item) ? "targetAudience"
              : /target platform/i.test(item) ? "platform"
                : /technical requirements/i.test(item) ? "technicalRequirements"
                  : /timeline/i.test(item) ? "timeline"
                    : /budget|commercial/i.test(item) ? "budget" : "other";
    items.push(`<li data-live-missing-field="${field}">${escapeHtml(item)}</li>`);
  });
  return `<div data-live-confirmations>${items.length ? `<ul>${items.join("")}</ul>` : "<p>No unresolved items were identified in the available project data.</p>"}</div>`;
}

function updatedRequirementResponses(requirement, questions) {
  const related = questions.filter((question) => question.sourceFindingId === requirement.id);
  if (!related.length) return `<p class="document-muted">This finding remains unresolved until it is agreed with the client.</p>`;
  return related.map((question) => hasQuestionAnswer(question)
    ? `<p data-live-response="${escapeHtml(question.id)}"><strong>Recorded client response (${escapeHtml(getQuestionStatus(question))}):</strong> ${escapeHtml(question.answer)}</p>`
    : `<p class="document-muted" data-live-no-response="${escapeHtml(question.id)}">Clarification status: ${escapeHtml(getQuestionStatus(question))}; no client answer has been recorded.</p>`
  ).join("") + (related.some(hasQuestionAnswer)
    ? `<p class="document-muted">A response is recorded as provided; it has not been automatically treated as confirmation.</p>`
    : `<p class="document-muted">This finding remains unresolved until it is agreed with the client.</p>`);
}

function updatedRequirementList(requirements, questions, preferences = {}) {
  const unresolved = requirements.filter((finding) => finding.status !== "Confirmed");
  return unresolved.length
    ? `<div class="document-requirements document-updated-requirements">${unresolved.map((finding) => `<div class="document-requirement" data-finding-id="${escapeHtml(finding.id)}">
        <strong><span data-finding-title>${escapeHtml(finding.title)}</span> ${preferences.showRequirementStatuses !== false ? `<span class="document-status" data-finding-status>Still ${escapeHtml(finding.status)}</span>` : ""}</strong>
        <p data-finding-detail>${escapeHtml(finding.detail)}</p><div data-live-responses>${updatedRequirementResponses(finding, questions)}</div>
      </div>`).join("")}</div>`
    : `<p class="document-muted">No unclear or missing requirements were returned by the initial analysis.</p>`;
}

function pendingClarificationList(questions) {
  const pending = questions.filter((question) => getQuestionStatus(question) !== "Answered");
  return pending.length
    ? `<ul data-live-pending>${pending.map((question) => `<li data-live-question-id="${escapeHtml(question.id)}">${escapeHtml(question.text || "Question not written yet.")} — ${escapeHtml(getQuestionStatus(question))}</li>`).join("")}</ul>`
    : `<p data-live-pending>No clarification questions are currently pending.</p>`;
}

function projectOverviewFallback(project) {
  const request = String(project?.request || "").trim();
  if (!request) return "";
  const sentences = request.split(/(?<=[.!?])\s+/).filter(Boolean);
  const overview = sentences.slice(0, 2).join(" ");
  return overview.length > 360 ? `${overview.slice(0, 357).trimEnd()}…` : overview;
}

function checklistDocumentList(deliverables) {
  const items = Array.isArray(deliverables) ? deliverables.filter((item) => item?.title?.trim()) : [];
  return `<ul class="document-checklist" data-document-list="deliverables">${items.map((item) => `<li data-deliverable-id="${escapeHtml(item.id)}" data-deliverable-source="${escapeHtml(item.source || "custom")}"><input type="checkbox"${item.completed ? " checked" : ""} aria-label="Mark ${escapeHtml(item.title)} complete"> <span data-deliverable-title>${escapeHtml(item.title)}</span></li>`).join("")}</ul>${items.length ? "" : `<p class="document-muted">No confirmed deliverables have been added yet.</p>`}`;
}

function syncDocumentDeliverables(html, deliverables) {
  if (!html) return html;
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const list = parsed.querySelector('[data-document-list="deliverables"]');
  if (!list) return parsed.body.innerHTML;
  const replacement = new DOMParser().parseFromString(checklistDocumentList(deliverables), "text/html");
  const nextList = replacement.body.querySelector('[data-document-list="deliverables"]');
  if (nextList) list.replaceWith(nextList);
  return parsed.body.innerHTML;
}

function confirmedDeliverables(requirements, existing = []) {
  const previous = new Map((existing || []).map((item) => [String(item.title || "").trim().toLowerCase(), item]));
  return requirements
    .filter((finding) => finding.status === "Confirmed" && finding.title?.trim())
    .map((finding, index) => {
      const title = finding.title.trim();
      const old = previous.get(title.toLowerCase());
      return { id: old?.id || `analysis-deliverable-${index}`, title, completed: Boolean(old?.completed), source: "analysis" };
    });
}

function createBriefDocumentHtml(project, requirements, questions, deliverables, stage, preferences = {}) {
  const data = project?.briefData || {};
  const date = project?.createdAt ? new Date(project.createdAt).toLocaleDateString() : "Not provided";
  const overview = data.description?.trim() || projectOverviewFallback(project) || "To be confirmed from the original client request.";
  const briefData = { ...data, description: overview };
  const includeAnswers = stage === "final";
  const title = stage === "final" ? "FINAL PROJECT BRIEF" : "INITIAL PROJECT DRAFT";
  return `<header class="document-top"><div class="document-brand">BRIEF<span>READY</span></div><span>${title}</span></header>
    <section data-document-section="overview"><h2>Project Overview</h2>
      <h1 data-document-fixed="true" contenteditable="false">${escapeHtml(project?.name || "Project brief")}</h1>
      <p class="document-subtitle" data-document-fixed="true" contenteditable="false">Prepared for ${escapeHtml(project?.client || "Client not specified")} · ${escapeHtml(date)}</p>
      <p data-document-field="overview" data-document-fixed="true" contenteditable="false">${escapeHtml(overview)}</p>
      <p class="document-source" data-document-field="original-message" data-document-fixed="true" contenteditable="false"><strong>Original client message</strong><br>${escapeHtml(project?.request || "No original client message is available.")}</p>
    </section>
    <section data-document-section="confirmed"><h2>Confirmed Requirements</h2>${requirementDocumentList(requirements, ["Confirmed"], preferences)}</section>
    <section data-document-section="unclear"><h2>Unclear Requirements</h2>${requirementDocumentList(requirements, ["Unclear"], preferences)}</section>
    <section data-document-section="missing"><h2>Missing Information</h2>${requirementDocumentList(requirements, ["Missing"], preferences)}</section>
    <section data-document-section="deliverables"><h2>Deliverable Checklist</h2>${checklistDocumentList(deliverables)}</section>
    <section data-document-section="questions"><h2>${includeAnswers ? "Clarification Questions & Client Answers" : "Clarification Questions"}</h2>${questionDocumentList(questions, { includeAnswers, readOnly: includeAnswers })}${stage === "initial" ? '<p class="document-custom-question-prompt" data-custom-question-prompt contenteditable="true" aria-label="Add custom questions"></p>' : ""}</section>
    ${stage === "initial" ? `<section data-document-section="pending"><h2>Pending Details / To Be Confirmed</h2>${unresolvedDocumentItems(requirements, questions, briefData)}</section>` : ""}
    <footer class="document-signoff"><span>BRIEFREADY / ${stage === "final" ? "FINAL BRIEF" : "INITIAL DRAFT"}</span><span>${stage === "final" ? "REVIEW BEFORE APPROVAL" : "EDIT AND SAVE BEFORE SHARING"}</span></footer>`;
}

function createInitialDraftHtml(project, requirements, questions, deliverables, preferences = {}) {
  return createBriefDocumentHtml(project, requirements, questions, deliverables, "initial", preferences);
}

function createFinalDraftHtml(project, requirements, questions, deliverables, preferences = {}) {
  return createBriefDocumentHtml(project, requirements, questions, deliverables, "final", preferences);
}

function sanitizeDocumentHtml(html) {
  const parsed = new DOMParser().parseFromString(String(html || ""), "text/html");
  const allowedTags = new Set(["ARTICLE", "HEADER", "FOOTER", "SECTION", "DIV", "SPAN", "H1", "H2", "H3", "H4", "P", "STRONG", "EM", "SMALL", "UL", "OL", "LI", "BLOCKQUOTE", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "INPUT", "BR"]);
  const allowedAttributes = new Set(["class", "contenteditable", "data-document-fixed", "data-document-section", "data-ai-generated-brief", "data-question-list", "data-question-id", "data-question-text", "data-question-rationale", "data-question-answer", "data-question-status", "data-custom-question-prompt", "data-project-field", "data-document-field", "data-document-list", "data-deliverable-id", "data-deliverable-source", "data-deliverable-title", "data-finding-id", "data-finding-title", "data-finding-status", "data-finding-detail", "data-finding-evidence", "data-live-responses", "data-live-response", "data-live-no-response", "data-live-pending", "data-live-confirmations", "data-live-question-id", "data-live-finding-id", "data-live-missing-field", "data-live-field", "data-live-source", "data-live-value", "type", "checked", "aria-label"]);
  Array.from(parsed.body.querySelectorAll("*")).forEach((element) => {
    if (!allowedTags.has(element.tagName)) {
      element.replaceWith(...Array.from(element.childNodes));
      return;
    }
    Array.from(element.attributes).forEach((attribute) => {
      if (!allowedAttributes.has(attribute.name)) element.removeAttribute(attribute.name);
    });
    if (element.tagName === "INPUT" && element.getAttribute("type") !== "checkbox") element.remove();
    if (element.tagName === "INPUT" && element.checked) element.setAttribute("checked", "");
    if (element.tagName === "INPUT" && !element.checked) element.removeAttribute("checked");
  });
  return parsed.body.innerHTML;
}

function createInitialDraftData(project, requirements, deliverables) {
  const data = project?.briefData || {};
  return {
    projectName: project?.name || "",
    clientName: project?.client || "",
    overview: data.description?.trim() || projectOverviewFallback(project),
    objectives: [...(data.objectives || [])],
    scope: [...(data.scope || [])],
    deliverables: deliverables.map((item) => ({ ...item })),
    requirements: requirements.map((item) => ({ ...item })),
    timeline: data.timeline || getConfirmedAnalysisValue(requirements, /timeline|deadline|launch|schedule|date/i),
    budget: data.budget || getConfirmedAnalysisValue(requirements, /budget|cost|price|fee|spend/i),
  };
}

function readInitialDraftData(html, originalData) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const readField = (name, fallback) => {
    const value = parsed.querySelector(`[data-document-field="${name}"]`)?.textContent?.trim();
    if (!value || value === "Not provided — to be confirmed." || value.startsWith("Needs clarification: ")) return fallback;
    return value;
  };
  const readProjectField = (name, fallback) => {
    const fields = Array.from(parsed.querySelectorAll(`[data-project-field="${name}"]`));
    const changed = fields.find((field) => field.textContent.trim() && field.textContent.trim() !== fallback);
    return changed?.textContent?.trim() || fields[0]?.textContent?.trim() || fallback;
  };
  const readList = (name, fallback) => {
    const list = parsed.querySelector(`[data-document-list="${name}"]`);
    return list ? Array.from(list.querySelectorAll(":scope > li")).map((item) => item.textContent.trim()).filter(Boolean) : fallback;
  };
  const requirementNodes = Array.from(parsed.querySelectorAll("[data-finding-id]"));
  const requirements = requirementNodes.length ? requirementNodes.map((node) => {
    const original = originalData.requirements.find((item) => String(item.id) === node.getAttribute("data-finding-id"));
    return original ? {
      ...original,
      title: node.querySelector("[data-finding-title]")?.textContent?.trim() || original.title,
      status: ANALYSIS_STATUSES.includes(node.querySelector("[data-finding-status]")?.textContent?.trim())
        ? node.querySelector("[data-finding-status]").textContent.trim()
        : original.status,
      detail: node.querySelector("[data-finding-detail]")?.textContent?.trim() || original.detail,
      evidence: node.querySelector("[data-finding-evidence]")?.textContent?.trim() === "No supporting phrase was returned by the analysis."
        ? ""
        : node.querySelector("[data-finding-evidence]")?.textContent?.trim() || "",
    } : null;
  }).filter(Boolean) : originalData.requirements;
  const deliverableList = parsed.querySelector('[data-document-list="deliverables"]');
  const editedDeliverables = deliverableList ? Array.from(deliverableList.querySelectorAll(":scope > li")).map((item, index) => {
    const id = item.getAttribute("data-deliverable-id") || `draft-deliverable-${Date.now()}-${index}`;
    return {
      id,
      title: item.querySelector("[data-deliverable-title]")?.textContent?.trim() || item.textContent.trim(),
      completed: Boolean(item.querySelector('input[type="checkbox"]')?.checked),
      source: item.getAttribute("data-deliverable-source") || "custom",
    };
  }).filter((item) => item.title) : originalData.deliverables;
  return {
    ...originalData,
    // Project identity, overview, and the original message are deliberately
    // fixed in both stages.  The remaining sections are the editable working
    // copy and are parsed back into the project state below.
    projectName: originalData.projectName,
    clientName: originalData.clientName,
    overview: originalData.overview,
    objectives: readList("objectives", originalData.objectives),
    scope: readList("scope", originalData.scope),
    deliverables: editedDeliverables,
    requirements,
    timeline: readField("timeline", originalData.timeline),
    budget: readField("budget", originalData.budget),
  };
}

function syncInitialDraftProjectFields(html, data) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  parsed.querySelectorAll('[data-project-field="name"]').forEach((field) => {
    field.textContent = data.projectName || "Project brief";
  });
  parsed.querySelectorAll('[data-project-field="client"]').forEach((field) => {
    field.textContent = data.clientName || "Client not specified";
  });
  return parsed.body.innerHTML;
}

function questionsFromDocumentHtml(html, currentQuestions, includeCustom = true) {
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const prompt = parsed.querySelector("[data-custom-question-prompt]")?.textContent?.trim() || "";
  const customPromptQuestions = prompt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const withCustomQuestions = [...currentQuestions];
  customPromptQuestions.forEach((text, index) => {
    if (withCustomQuestions.some((question) => question.source === "custom" && question.text?.trim() === text)) return;
    withCustomQuestions.push({
      id: `custom-${Date.now()}-${index}`,
      source: "custom",
      text,
      category: "Functionality",
      rationale: "Added from the initial project draft.",
      sourceFindingTitle: "Custom question",
      answer: "",
      responseStatus: "Pending",
      sent: false,
    });
  });
  const list = parsed.querySelector("[data-question-list]");
  if (!list) return withCustomQuestions;
  const nodes = Array.from(list.querySelectorAll("[data-question-id]"));
  const presentIds = new Set(nodes.map((node) => node.getAttribute("data-question-id")));
  const retained = withCustomQuestions.filter((question) => (
    includeCustom ? presentIds.has(String(question.id)) : question.source === "custom" || presentIds.has(String(question.id))
  ));
  return retained.map((question) => {
    const node = nodes.find((candidate) => candidate.getAttribute("data-question-id") === String(question.id));
    if (!node) return question;
    const text = node.querySelector("[data-question-text]")?.textContent ?? question.text;
    const rationale = node.querySelector("[data-question-rationale]")?.textContent ?? question.rationale;
    const answer = node.querySelector("[data-question-answer]")?.textContent ?? question.answer;
    const status = node.querySelector("[data-question-status]")?.textContent?.trim();
    return {
      ...question,
      text,
      rationale,
      answer: answer === "No client response recorded yet." ? "" : answer,
      responseStatus: QUESTION_RESPONSE_STATUSES.includes(status) ? status : question.responseStatus,
    };
  });
}

function syncDocumentQuestions(html, questions, includeCustom, project = null) {
  if (!html) return html;
  const parsed = new DOMParser().parseFromString(sanitizeDocumentHtml(html), "text/html");
  const list = parsed.querySelector("[data-question-list]");
  if (!list && includeCustom) {
    // Older saved final briefs may contain only the generated body and have no
    // structured question list. Replace any stale clarification section with
    // the current saved Q&A so answers survive reopen/export as well.
    parsed.querySelectorAll('[data-document-section="questions"], [data-document-section="pending"], [data-ai-generated-brief]').forEach((section) => section.remove());
    Array.from(parsed.querySelectorAll("section")).forEach((section) => {
      const heading = section.querySelector("h2, h3")?.textContent || "";
      if (/clarification questions/i.test(heading)) section.remove();
    });
    const section = parsed.createElement("section");
    section.setAttribute("data-document-section", "questions");
    section.innerHTML = `<h2>Clarification Questions &amp; Client Answers</h2>${questionDocumentList(questions, { includeAnswers: true, readOnly: true })}`;
    const signoff = parsed.body.querySelector(".document-signoff");
    if (signoff) signoff.before(section);
    else parsed.body.append(section);
    return parsed.body.innerHTML;
  }
  if (!list) return parsed.body.innerHTML;
  // The final brief already communicates unresolved work through requirement
  // statuses and the Q&A block. Remove legacy duplicate sections on reopen.
  if (includeCustom) {
    parsed.querySelectorAll('[data-document-section="pending"], [data-ai-generated-brief]').forEach((section) => section.remove());
  }
  const visibleQuestions = includeCustom ? questions : questions.filter((question) => question.source === "analysis");
  list.innerHTML = questionDocumentList(visibleQuestions, { includeAnswers: includeCustom, includeCustom, readOnly: includeCustom })
    .replace(/^<div class="document-question-list" data-question-list>|<\/div>$/g, "");
  if (includeCustom && project) {
    const data = project.initialDraft?.data || createInitialDraftData(project, project.analysis || [], project.deliverables || []);
    const requirements = data.requirements || project.analysis || [];
    const briefData = {
      ...project.briefData,
      description: data.overview,
      objectives: data.objectives,
      scope: data.scope,
      deliverables: data.deliverables,
      timeline: data.timeline,
      budget: data.budget,
    };

    parsed.querySelectorAll(".document-updated-requirements [data-live-responses]").forEach((responses) => {
      const findingNode = responses.closest("[data-finding-id]");
      const finding = requirements.find((item) => String(item.id) === findingNode?.getAttribute("data-finding-id"));
      if (finding) responses.innerHTML = updatedRequirementResponses(finding, questions);
    });

    const pending = parsed.querySelector("[data-live-pending]");
    if (pending) {
      const replacement = new DOMParser().parseFromString(pendingClarificationList(questions), "text/html").body.firstElementChild;
      if (replacement) pending.replaceWith(replacement);
    }

    const confirmations = parsed.querySelector("[data-live-confirmations]");
    if (confirmations) {
      const customItems = confirmations.querySelectorAll("li:not([data-live-finding-id]):not([data-live-question-id]):not([data-live-missing-field])");
      const preservedItems = Array.from(customItems).map((item) => item.outerHTML).join("");
      const replacement = new DOMParser().parseFromString(unresolvedDocumentItems(requirements, questions, briefData), "text/html").body.firstElementChild;
      if (replacement) {
        const replacementList = replacement.querySelector("ul") || replacement;
        replacementList.insertAdjacentHTML("beforeend", preservedItems);
        confirmations.replaceWith(replacement);
      }
    }

    const liveField = (fieldName, category, pattern) => {
      const element = parsed.querySelector(`[data-live-field="${fieldName}"]`);
      if (!element || element.textContent.trim() !== element.getAttribute("data-live-value")) return;
      if (element.getAttribute("data-live-source") === "analysis") return;
      const base = briefData[fieldName]?.trim() || getConfirmedAnalysisValue(requirements, pattern);
      const response = getCategoryResponse(questions, category);
      const unclear = category === "Timeline" ? getUnclearAnalysisEvidence(requirements, pattern) : "";
      const value = base || response?.answer || (unclear ? `Unclear in original message: ${unclear}` : "Not provided — to be confirmed.");
      const source = base ? "analysis" : response ? "response" : unclear ? "unclear" : "missing";
      const text = base ? `Initial analysis: ${value}` : response ? `Client response (${getQuestionStatus(response)}): ${value}` : value;
      element.textContent = text;
      element.setAttribute("data-live-source", source);
      element.setAttribute("data-live-value", text);
    };
    liveField("timeline", "Timeline", /timeline|deadline|launch|schedule|date/i);
    liveField("budget", "Budget", /budget|cost|price|fee|spend/i);
  }
  return parsed.body.innerHTML;
}

function readSavedSettings() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}");
    return {
      compactMode: saved.compactMode === true,
      reducedMotion: saved.reducedMotion === true,
      theme: ["dark", "light", "system"].includes(saved.theme) ? saved.theme : "dark",
      preferredBriefFormat: BRIEF_FORMAT_OPTIONS.includes(saved.preferredBriefFormat) ? saved.preferredBriefFormat : "Detailed",
      showRequirementStatuses: saved.showRequirementStatuses !== false,
      showSourceQuotes: saved.showSourceQuotes !== false,
    };
  } catch {
    return {
      compactMode: false,
      reducedMotion: false,
      theme: "dark",
      preferredBriefFormat: "Detailed",
      showRequirementStatuses: true,
      showSourceQuotes: true,
    };
  }
}

function App() {
  const [page, setPage] = useState("landing");
  const [projects, setProjects] = useState([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsLoadError, setProjectsLoadError] = useState("");
  const [settings, setSettings] = useState(readSavedSettings);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [authNotice, setAuthNotice] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState([]);
  const [activeProject, setActiveProject] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarProjectMenuId, setSidebarProjectMenuId] = useState(null);
  const [renamingProjectId, setRenamingProjectId] = useState(null);
  const [renameDraft, setRenameDraft] = useState("");
  const requirements = Array.isArray(activeProject?.analysis) ? activeProject.analysis : [];
  const deliverables = Array.isArray(activeProject?.deliverables) ? activeProject.deliverables : [];
  const [questions, setQuestions] = useState([]);
  const [request, setRequest] = useState("");
  const [projectName, setProjectName] = useState("");
  const [clientName, setClientName] = useState("");
  const [toast, setToast] = useState("");
  const [aiWorkflow, setAiWorkflow] = useState({ status: "idle", message: "" });
  const [mobileNav, setMobileNav] = useState(false);
  const [filter, setFilter] = useState("All");
  const signupFlowRef = useRef(null);
  const projectDetailsRef = useRef(new Map());
  if (!signupFlowRef.current) signupFlowRef.current = createSignupFlow();

  const loadProjectDetails = useCallback((projectId) => {
    const key = String(projectId);
    const cached = projectDetailsRef.current.get(key);
    if (cached) return cached;

    const promise = (async () => {
      const [record, savedQuestions] = await Promise.all([
        readProject(projectId),
        loadClarifications(projectId).catch(() => []),
      ]);
      record.project_clarifications = { questions: savedQuestions };
      return backendProjectToUi(record);
    })();

    projectDetailsRef.current.set(key, promise);
    promise.catch(() => {
      if (projectDetailsRef.current.get(key) === promise) projectDetailsRef.current.delete(key);
    });
    return promise;
  }, []);

  useEffect(() => {
    if (!supabase) return undefined;
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted || signupFlowRef.current?.shouldSuppressAuthStateEvents()) return;
      setSession(data.session || null);
      setAuthReady(true);
      if (data.session) setPage("dashboard");
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      applySignupAuthStateEvent({
        event,
        nextSession,
        mounted,
        signupFlow: signupFlowRef.current,
        setSession,
        setAuthReady,
        setPage,
      });
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session) {
      setProjectsLoading(false);
      return;
    }
    let cancelled = false;
    setProjects([]);
    projectDetailsRef.current.clear();
    setProjectsLoading(true);
    setProjectsLoadError("");

    const loadSavedProjects = async () => {
      try {
        const listedProjects = await listProjects();
        const summaries = Array.isArray(listedProjects) ? listedProjects : [];
        if (cancelled) return;

        // Paint the workspace from the cheap list response first. Full brief
        // records are hydrated in the background so the dashboard never waits
        // on N+1 detail requests before becoming usable.
        const safeSummaries = summaries || [];
        setProjects(safeSummaries.map(projectSummaryToUi));
        setProjectsLoading(false);

        let cursor = 0;
        const hydrateWorker = async () => {
          while (!cancelled) {
            const summary = safeSummaries[cursor++];
            if (!summary) return;
            try {
              const detail = await loadProjectDetails(summary.id);
              if (!cancelled) {
                setProjects((current) => current.map((project) => project.id === detail.id ? detail : project));
              }
            } catch {
              // Keep the lightweight summary visible; opening it will retry.
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, safeSummaries.length) }, hydrateWorker));
      } catch (error) {
        if (!cancelled) {
          const message = error.message || "Saved briefs could not be loaded.";
          setProjectsLoadError(message);
          notify(message);
        }
      } finally {
        if (!cancelled) setProjectsLoading(false);
      }
    };

    loadSavedProjects();
    return () => { cancelled = true; };
  }, [session?.user?.id]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("compact-mode", settings.compactMode);
    root.classList.toggle("reduce-motion", settings.reducedMotion);
    const systemTheme = window.matchMedia?.("(prefers-color-scheme: light)");
    const applyTheme = () => {
      root.dataset.theme = settings.theme === "system"
        ? (systemTheme?.matches ? "light" : "dark")
        : settings.theme;
    };
    applyTheme();
    systemTheme?.addEventListener?.("change", applyTheme);
    return () => systemTheme?.removeEventListener?.("change", applyTheme);
  }, [settings.compactMode, settings.reducedMotion, settings.theme]);

  useEffect(() => {
    const closePanels = (event) => {
      if (event.type === "keydown" && event.key === "Escape") {
        setProfileMenuOpen(false);
        setNotificationsOpen(false);
        setSidebarProjectMenuId(null);
        setRenamingProjectId(null);
        setMobileNav(false);
      }
      if (event.type === "mousedown") {
        if (!event.target.closest(".profile-menu-wrap")) setProfileMenuOpen(false);
        if (!event.target.closest(".notification-wrap")) setNotificationsOpen(false);
        if (!event.target.closest(".sidebar-project-menu-wrap")) setSidebarProjectMenuId(null);
      }
    };
    document.addEventListener("mousedown", closePanels);
    document.addEventListener("keydown", closePanels);
    return () => {
      document.removeEventListener("mousedown", closePanels);
      document.removeEventListener("keydown", closePanels);
    };
  }, []);

  useEffect(() => {
    if (!activeProject) return;
    setActiveProject((project) => {
      if (project?.id !== activeProject.id) return project;
      return {
        ...project,
        questions,
        initialDraft: project.initialDraft?.html ? {
          ...project.initialDraft,
          html: syncDocumentQuestions(project.initialDraft.html, questions, false),
        } : project.initialDraft,
        finalDraft: project.finalDraft?.html ? {
          ...project.finalDraft,
          html: syncDocumentQuestions(project.finalDraft.html, questions, true, project),
        } : project.finalDraft,
      };
    });
    setProjects((old) => old.map((project) => project.id === activeProject.id ? {
      ...project,
      questions,
      initialDraft: project.initialDraft?.html ? {
        ...project.initialDraft,
        html: syncDocumentQuestions(project.initialDraft.html, questions, false),
      } : project.initialDraft,
      finalDraft: project.finalDraft?.html ? {
        ...project.finalDraft,
        html: syncDocumentQuestions(project.finalDraft.html, questions, true, project),
      } : project.finalDraft,
    } : project));
  }, [activeProject?.id, questions]);

  const notify = (message) => {
    setToast(message);
    window.clearTimeout(window.__briefReadyToast);
    window.__briefReadyToast = window.setTimeout(() => setToast(""), 2600);
  };

  const beginProjectRename = (project) => {
    setSidebarCollapsed(false);
    setSidebarProjectMenuId(null);
    setRenamingProjectId(project.id);
    setRenameDraft(project.name);
  };

  const cancelProjectRename = () => {
    setRenamingProjectId(null);
    setRenameDraft("");
  };

  const saveProjectRename = (projectId) => {
    const name = renameDraft.trim();
    if (!name) {
      notify("Enter a project name before saving.");
      return;
    }
    const updatedAt = new Date().toISOString();
    setProjects((old) => old.map((project) => project.id === projectId
      ? { ...project, name, updated: "Just now", updatedAt }
      : project));
    setActiveProject((project) => project?.id === projectId
      ? { ...project, name, updated: "Just now", updatedAt }
      : project);
    cancelProjectRename();
    notify("Project renamed and saved.");
  };

  const deleteProject = async (project) => {
    const confirmed = window.confirm(`Delete "${project.name}"? This will permanently remove this brief from this device.`);
    if (!confirmed) return;
    try {
      if (project.remote) await deleteRemoteProject(project.id);
    } catch (error) {
      notify(error.message || "The project could not be deleted.");
      return;
    }
    setProjects((old) => old.filter((item) => item.id !== project.id));
    projectDetailsRef.current.delete(String(project.id));
    setSidebarProjectMenuId(null);
    if (activeProject?.id === project.id) {
      setActiveProject(null);
      setQuestions([]);
      setRequest("");
      setProjectName("");
      setClientName("");
      navigate("dashboard");
    }
    notify("Project deleted.");
  };

  const navigate = (next) => {
    setPage(next);
    setMobileNav(false);
    setProfileMenuOpen(false);
    setNotificationsOpen(false);
    setSidebarProjectMenuId(null);
  };

  const startNewProject = () => {
    setActiveProject(null);
    setRequest("");
    setProjectName("");
    setClientName("");
    setQuestions([]);
    setAiWorkflow({ status: "idle", message: "" });
    navigate("request");
  };

  const handleAuthenticate = async ({ mode, name, email, password }) => {
    setAuthNotice("");
    if (!supabase) return { error: "Authentication is not configured for this deployment yet." };
    const domain = email.trim().toLowerCase().split("@")[1] || "";
    const recognizedDomains = new Set(["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "proton.me", "protonmail.com", "live.com", "aol.com", "zoho.com", "yandex.com"]);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !recognizedDomains.has(domain)) {
      return { error: "Please enter a valid email from a recognized provider (for example, Gmail or Yahoo)." };
    }
    if (mode === "signup") {
      const signupResponse = await signupFlowRef.current.submit({
        auth: supabase.auth,
        email,
        name,
        password,
        redirectTo: window.location.origin,
      });
      setSession(null);
      setAuthNotice(signupResponse.message);
      return signupResponse;
    }
    if (signupFlowRef.current.isSignupOperationPending()) {
      return { error: "A signup attempt is still finishing. Please wait and try signing in again." };
    }
    const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (result.error) return { error: result.error.message };
    if (!result.data.session) {
      const message = "Check your email to confirm your account, then return here to sign in.";
      setAuthNotice(message);
      return { message, requiresVerification: true, email: email.trim() };
    }
    signupFlowRef.current.releaseAuthStateEvents();
    setSession(result.data.session);
    setPage("dashboard");
    return {};
  };

  const handleVerifySignup = async ({ email, token }) => {
    if (!supabase) return { error: "Authentication is not configured for this deployment yet." };
    const result = await signupFlowRef.current.verify({ auth: supabase.auth, email, token });
    if (result.message) setAuthNotice("Email confirmed. Your workspace is ready.");
    return result;
  };

  const handlePrepareSignupVerification = async () => {
    if (!supabase) return false;
    return await signupFlowRef.current.prepareVerification(supabase.auth);
  };

  const handleRequestPasswordReset = async (email) => {
    if (!supabase) return { error: "Authentication is not configured for this deployment yet." };
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/?reset-password=1` });
    if (error) return { error: error.message };
    return { message: "If an account exists for that email, a password reset link has been sent." };
  };

  const handleUpdatePassword = async (password) => {
    if (!supabase) return { error: "Authentication is not configured for this deployment yet." };
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { error: error.message };
    setPage("login");
    return { message: "Password updated. Please sign in with your new password." };
  };

  const handleSignOut = async () => {
    if (supabase) await supabase.auth.signOut();
    setProjects([]);
    setProjectsLoading(false);
    setProjectsLoadError("");
    setActiveProject(null);
    setProfileMenuOpen(false);
    setAuthNotice("");
    navigate("landing");
  };

  const handleDeleteAccount = async () => {
    if (!supabase) return { error: "Authentication is not configured for this deployment." };
    const { error } = await supabase.rpc("delete_current_user_account");
    if (error) {
      const message = error.message || "Your account could not be deleted.";
      return {
        error: message.includes("function") || message.includes("does not exist")
          ? "Account deletion is not enabled on this workspace yet. Apply the latest Supabase migration and try again."
          : message,
      };
    }
    await supabase.auth.signOut({ scope: "global" }).catch(() => {});
    setProjects([]);
    setProjectsLoading(false);
    setProjectsLoadError("");
    projectDetailsRef.current.clear();
    setActiveProject(null);
    setQuestions([]);
    setRequest("");
    setProjectName("");
    setClientName("");
    setProfileMenuOpen(false);
    setAuthNotice("");
    navigate("landing");
    return {};
  };

  const createProject = (event) => {
    event.preventDefault();
    const now = new Date().toISOString();
    const project = {
      id: Date.now(), name: projectName.trim(), client: clientName.trim() || "New client",
      status: "Draft", updated: "Just now", createdAt: now, updatedAt: now,
      progress: 0, category: "New project", request, analysis: null, briefData: null,
      deliverables: [], questions: [], analysisStatus: "pending", briefStatus: "Draft",
    };
    if (!project.name) return;
    setProjects((old) => [project, ...old]);
    setActiveProject(project);
    setQuestions([]);
    setProjectName("");
    setClientName("");
    navigate("request");
  };

  const openProject = async (project) => {
    let resolvedProject = project;
    if (project?.summaryOnly) {
      try {
        resolvedProject = await loadProjectDetails(project.id);
        setProjects((current) => current.map((item) => item.id === resolvedProject.id ? resolvedProject : item));
      } catch (error) {
        notify(error.message || "This brief could not be opened. Please try again.");
        return;
      }
    }
    setAiWorkflow({ status: "idle", message: "" });
    setActiveProject(resolvedProject);
    setRequest(resolvedProject.request || "");
    setProjectName(resolvedProject.name || "");
    setClientName(resolvedProject.client === "Client not specified" ? "" : resolvedProject.client || "");
    const savedQuestions = Array.isArray(resolvedProject.questions)
      ? resolvedProject.questions
      : Array.isArray(resolvedProject.analysis) ? questionsFromFindings(resolvedProject.analysis) : [];
    setQuestions(savedQuestions.map((question) => ({
      ...question,
      sourceFindingTitle: question.sourceFindingTitle || resolvedProject.analysis?.find((finding) => finding.id === question.sourceFindingId)?.title || "",
      responseStatus: QUESTION_RESPONSE_STATUSES.includes(question.responseStatus)
        ? question.responseStatus
        : question.answer?.trim() ? "Answered" : "Pending",
    })));
    navigate("overview");
  };

  const startAnalysis = async (event) => {
    event.preventDefault();
    if (!request.trim()) {
      notify("Add the client’s message before reviewing requirements.");
      return;
    }
    if (!projectName.trim()) {
      notify("Add a project name before continuing.");
      return;
    }
    const now = new Date().toISOString();
    setAiWorkflow({ status: "idle", message: "" });
    let project;
    try {
      if (!session) {
        notify("Please sign in before creating a brief.");
        return;
      }
      if (activeProject?.remote && activeProject.request === request.trim()) {
        project = {
          ...activeProject,
          name: projectName.trim(),
          client: clientName.trim() || "Client not specified",
          analysis: null,
          briefData: null,
          initialDraft: null,
          finalDraft: null,
          deliverables: (activeProject.deliverables || []).filter((item) => item.source !== "analysis"),
          analysisStatus: "pending",
          briefStatus: "Draft",
          updated: "Just now",
          updatedAt: now,
        };
      } else {
        const saved = await createRemoteProject({ title: projectName.trim(), original_request: request.trim() });
        project = {
          ...backendProjectToUi(saved),
          name: projectName.trim(),
          client: clientName.trim() || "Client not specified",
          request: request.trim(),
          analysis: null,
          analysisStatus: "pending",
          briefStatus: "Draft",
          createdAt: saved.created_at || now,
          updatedAt: saved.created_at || now,
        };
      }
    } catch (error) {
      notify(error.message || "The project could not be saved. Please sign in again and retry.");
      return;
    }
    setActiveProject(project);
    setProjects((old) => [project, ...old.filter((item) => item.id !== project.id)]);
    const sameProject = Boolean(activeProject?.remote && activeProject.request === request.trim());
    setQuestions((old) => questionsForAnalysisStart(old, { sameProject }));
    navigate("analysis");
  };

  const saveAnalysisResult = useCallback((projectId, findings, briefData = EMPTY_BRIEF_DATA, generatedQuestions = [], aiProvider = null) => {
    if (projectId === null || projectId === undefined) return;
    const updateProject = (project) => {
      if (project?.id !== projectId) return project;
      const currentDeliverables = Array.isArray(project.deliverables) ? project.deliverables : [];
      const previousGenerated = new Map(currentDeliverables.filter((item) => item.source === "analysis").map((item) => [item.title, item]));
      const generatedDeliverables = confirmedDeliverables(findings, currentDeliverables).map((item) => ({
        ...item,
        completed: previousGenerated.get(item.title)?.completed || item.completed,
      }));
      const customDeliverables = currentDeliverables.filter((item) => item.source !== "analysis");
      return {
        ...project,
        analysis: findings,
        briefData,
        aiProvider,
        deliverables: [...generatedDeliverables, ...customDeliverables],
        analysisStatus: "complete",
      };
    };
    setActiveProject(updateProject);
    setProjects((old) => old.map(updateProject));
    setQuestions((old) => {
      const previous = new Map(old.filter((question) => question.source === "analysis").map((question) => [question.sourceFindingId, question]));
      const customQuestions = old
        .filter((question) => question.source !== "analysis")
        .map((question) => ({ ...question, source: "custom" }));
      const generated = (generatedQuestions.length ? generatedQuestions : questionsFromFindings(findings)).map((question) => {
        const saved = previous.get(question.sourceFindingId);
        return saved ? {
          ...question, text: saved.text, category: saved.category, answer: saved.answer,
          responseStatus: saved.responseStatus, rationale: saved.rationale, sent: saved.sent,
        } : question;
      });
      return [...generated, ...customQuestions];
    });
  }, []);

  const updateBriefProject = useCallback((projectId, changes) => {
    if (projectId === null || projectId === undefined) return;
    setActiveProject((project) => project?.id === projectId ? { ...project, ...changes } : project);
    setProjects((old) => old.map((project) => project.id === projectId ? { ...project, ...changes } : project));
  }, []);

  const updateDeliverables = useCallback((projectId, update, stage = "final") => {
    if (projectId === null || projectId === undefined) return;
    const apply = (project) => {
      if (project?.id !== projectId) return project;
      const current = Array.isArray(project.deliverables) ? project.deliverables : [];
      const next = typeof update === "function" ? update(current) : update;
      return {
        ...project,
        deliverables: next,
        initialDraft: project.initialDraft?.html ? { ...project.initialDraft, html: syncDocumentDeliverables(project.initialDraft.html, next) } : project.initialDraft,
        finalDraft: project.finalDraft?.html ? { ...project.finalDraft, html: syncDocumentDeliverables(project.finalDraft.html, next) } : project.finalDraft,
      };
    };
    setActiveProject(apply);
    setProjects((old) => old.map(apply));
    const currentProject = activeProject?.id === projectId ? activeProject : projects.find((project) => project.id === projectId);
    if (currentProject?.remote && session) {
      const next = typeof update === "function" ? update(currentProject.deliverables || []) : update;
      saveRemoteBrief(projectId, {
        body: stage === "initial"
          ? syncDocumentDeliverables(currentProject.initialDraft?.html || "", next)
          : syncDocumentDeliverables(currentProject.finalDraft?.html || "", next),
        checklist: (next || []).filter((item) => item?.title?.trim()).map((item) => ({ text: item.title.trim(), checked: Boolean(item.completed) })),
        stage,
      }).catch((error) => notify(error.message || "Checklist changes could not be saved."));
    }
  }, [activeProject, projects, session]);

  const generateInitialDraft = () => {
    if (!activeProject || !Array.isArray(activeProject.analysis)) {
      notify("Complete the requirement analysis before generating the initial draft.");
      return;
    }
    const savedDraft = activeProject.initialDraft || {
      html: createInitialDraftHtml(activeProject, requirements, questions, deliverables, settings),
      data: createInitialDraftData(activeProject, requirements, deliverables),
      createdAt: new Date().toISOString(),
    };
    updateBriefProject(activeProject.id, { initialDraft: savedDraft });
    navigate("initialDraft");
  };

  const openFinalBrief = () => {
    if (!activeProject) return;
    if (!activeProject.initialDraft?.html) {
      notify("Generate and save the initial draft before creating the final project brief.");
      navigate("analysis");
      return;
    }
    const initialData = activeProject.initialDraft?.data || createInitialDraftData(activeProject, requirements, deliverables);
    const finalProject = {
      ...activeProject,
      name: initialData.projectName || activeProject.name,
      client: initialData.clientName || activeProject.client,
      briefData: {
        ...activeProject.briefData,
        description: initialData.overview,
        objectives: initialData.objectives,
        scope: initialData.scope,
        deliverables: initialData.deliverables,
        timeline: initialData.timeline,
        budget: initialData.budget,
      },
    };
    const firstDraftChanged = activeProject.initialDraft?.updatedAt &&
      activeProject.finalDraft?.sourceDraftUpdatedAt !== activeProject.initialDraft.updatedAt;
    const savedFinal = activeProject.finalDraft?.html && !firstDraftChanged
      ? { ...activeProject.finalDraft, html: syncDocumentQuestions(activeProject.finalDraft.html, questions, true, activeProject) }
      : {
          html: createFinalDraftHtml(finalProject, initialData.requirements, questions, initialData.deliverables, settings),
          createdAt: new Date().toISOString(),
          sourceDraftUpdatedAt: activeProject.initialDraft?.updatedAt || activeProject.initialDraft?.createdAt,
        };
    updateBriefProject(activeProject.id, { finalDraft: savedFinal });
    navigate("brief");
  };

  const saveEditableDocument = async (key, html) => {
    if (!activeProject) return;
    const safeHtml = sanitizeDocumentHtml(html);
    const updatedQuestions = questionsFromDocumentHtml(safeHtml, questions, key === "finalDraft");
    if (key === "initialDraft") {
      const currentData = activeProject.initialDraft?.data || createInitialDraftData(activeProject, requirements, deliverables);
      const data = readInitialDraftData(safeHtml, currentData);
      const normalizedData = {
        ...data,
        deliverables: data.deliverables.map((item, index) => ({
          ...item,
          id: item.id || `draft-deliverable-${index}`,
        })),
      };
      const savedHtml = syncInitialDraftProjectFields(safeHtml, normalizedData);
      const projectChanges = {
        name: normalizedData.projectName,
        client: normalizedData.clientName,
        deliverables: normalizedData.deliverables,
        initialDraft: { ...activeProject.initialDraft, html: savedHtml, data: normalizedData, updatedAt: new Date().toISOString() },
      };
      updateBriefProject(activeProject.id, projectChanges);
      if (activeProject.remote && session) {
        try {
          await saveRemoteBrief(activeProject.id, {
            body: savedHtml,
            checklist: normalizedData.deliverables.map((item) => ({ text: item.title, checked: Boolean(item.completed) })),
            stage: "initial",
          });
        } catch (error) {
          notify(error.message || "The initial draft could not be saved to your workspace.");
        }
      }
    } else {
      updateBriefProject(activeProject.id, {
        finalDraft: { ...activeProject.finalDraft, html: safeHtml, updatedAt: new Date().toISOString() },
        deliverables: readDocumentDeliverables(safeHtml, activeProject.deliverables || []),
      });
    }
    if (updatedQuestions !== questions) {
      setQuestions(updatedQuestions);
    }
  };

  const saveAnalysisStatus = useCallback((projectId, status) => {
    if (projectId === null || projectId === undefined) return;
    setActiveProject((project) => project?.id === projectId ? { ...project, analysisStatus: status } : project);
    setProjects((old) => old.map((project) => project.id === projectId ? { ...project, analysisStatus: status } : project));
  }, []);

  const saveBrief = async (projectId) => {
    const project = activeProject?.id === projectId ? activeProject : projects.find((item) => item.id === projectId);
    if (!session) {
      notify("Create an account or sign in to save this brief and checklist.");
      return;
    }
    const updatedAt = new Date().toISOString();
    const sourceBody = project?.finalDraft?.html || (project ? createFinalDraftHtml(project, project.analysis || [], questions, project.deliverables || [], settings) : "");
    const body = syncDocumentQuestions(sourceBody, questions, true, project);
    const checklist = (project?.deliverables || [])
      .filter((item) => item.title?.trim())
      .map((item) => ({ text: item.title.trim(), checked: Boolean(item.completed) }));
    try {
      if (project?.remote) {
        await saveRemoteBrief(projectId, { body, checklist, stage: "final" });
        await saveClarifications(projectId, questions);
      }
      const update = (item) => item.id === projectId
        ? { ...item, briefStatus: "Ready for Review", updated: "Just now", updatedAt }
        : item;
      setProjects((old) => old.map(update));
      setActiveProject((item) => item?.id === projectId ? update(item) : item);
      notify(project?.remote ? "Brief and checklist saved to your workspace." : "Brief marked ready for review.");
    } catch (error) {
      notify(error.message || "The brief could not be saved.");
    }
  };

  const saveQuestions = async (projectId) => {
    if (!session) {
      notify("Create an account or sign in to save questions and client responses.");
      return;
    }
    if (questions.some((question) => !question.text?.trim())) {
      notify("Fill in or remove blank questions before saving.");
      return;
    }
    try {
      await saveClarifications(projectId, questions);
      const project = activeProject?.id === projectId ? activeProject : projects.find((item) => item.id === projectId);
      if (project?.remote && project.finalDraft?.html) {
        const body = syncDocumentQuestions(project.finalDraft.html, questions, true, project);
        await saveRemoteBrief(projectId, {
          body,
          checklist: (project.deliverables || []).filter((item) => item.title?.trim()).map((item) => ({ text: item.title.trim(), checked: Boolean(item.completed) })),
          stage: "final",
        });
        updateBriefProject(projectId, { finalDraft: { ...project.finalDraft, html: body, updatedAt: new Date().toISOString() } });
      }
      notify("Questions and responses saved to your workspace.");
    } catch (error) {
      notify(error.message || "Questions could not be saved.");
    }
  };

  const generateAiBrief = async () => {
    const project = activeProject;
    if (!project?.initialDraft?.html) {
      notify("Generate the initial project draft before generating the final brief.");
      navigate("analysis");
      return;
    }
    if (!project.remote || !session) {
      notify("Generating a project brief requires a signed-in project.");
      return;
    }
    setAiWorkflow({ status: "loading", message: "Applying client answers and generating the brief…" });
    try {
      const findings = toBackendFindings(project.analysis || []);
      const answers = toBackendAnswers(questions);
      if (answers.length > 50) throw new Error("The backend accepts up to 50 clarification answers per request. Save or remove questions before continuing.");
      const answered = answers.filter((answer) => answer.answer);
      let finalFindings = findings;
      let clarificationNotes = [];
      let resolutionProvider = null;
      if (answered.length) {
        try {
          const resolved = await resolveClarificationAnswers(project.id, { answers: answered, items: findings, persist: false });
          resolutionProvider = readAiProvider(resolved);
          if (!Array.isArray(resolved.items)) throw new Error("The backend did not return resolved requirements.");
          clarificationNotes = Array.isArray(resolved.clarification_notes) ? resolved.clarification_notes : [];
          if (resolutionProvider.provider === "ai") {
            finalFindings = resolved.items;
            await saveRequirements(project.id, finalFindings);
          }
        } catch (error) {
          // A clarification-resolution failure should not block the final
          // brief. The generate endpoint accepts the raw Q&A directly, so
          // preserve the answers as notes and continue with the grounded
          // findings from the completed analysis.
          clarificationNotes = answered.map((answer) => (
            answer.question ? `${answer.question} -> ${answer.answer}` : answer.answer
          ));
          resolutionProvider = null;
        }
      }

      const result = await generateRemoteBrief(project.id, {
        items: finalFindings,
        clarification_notes: clarificationNotes,
        clarifications: answered,
        initial_brief: project.initialDraft?.html || "",
        persist: false,
      });
      const briefProvider = readAiProvider(result);
      if (!result.brief || typeof result.brief.body !== "string" || !Array.isArray(result.brief.checklist)) {
        throw new Error("The backend returned a brief in an unexpected format.");
      }
      const requirements = finalFindings.map(toUiFinding);
      const currentDeliverables = project.deliverables || [];
      const existingByTitle = new Map(currentDeliverables.map((item) => [String(item.title || "").trim().toLowerCase(), item]));
      // The checklist is derived from confirmed findings only.  The model's
      // prose is still useful for provider status, but it cannot turn an
      // unclear or missing requirement into a deliverable.
      const generatedDeliverables = confirmedDeliverables(requirements, currentDeliverables);
      const generatedTitles = new Set(generatedDeliverables.map((item) => item.title.toLowerCase()));
      const preservedCustom = currentDeliverables.filter((item) => item.source !== "analysis" && !generatedTitles.has(String(item.title || "").trim().toLowerCase()));
      const finalData = project.initialDraft?.data || createInitialDraftData(project, requirements, currentDeliverables);
      const finalProject = {
        ...project,
        analysis: requirements,
        briefData: {
          ...project.briefData,
          description: finalData.overview,
          objectives: finalData.objectives,
          scope: finalData.scope,
          timeline: finalData.timeline,
          budget: finalData.budget,
        },
      };
      const finalDeliverables = [...generatedDeliverables, ...preservedCustom];
      updateBriefProject(project.id, {
        analysis: requirements,
        generatedBriefBody: result.brief.body,
        briefProvider,
        latestAiProvider: resolutionProvider || briefProvider,
        finalDraft: {
          ...(project.finalDraft || {}),
          html: createFinalDraftHtml(finalProject, requirements, questions, finalDeliverables, settings),
          updatedAt: new Date().toISOString(),
          sourceDraftUpdatedAt: project.initialDraft?.updatedAt || project.initialDraft?.createdAt,
        },
        deliverables: finalDeliverables,
        analysisStatus: "complete",
        briefStatus: "Draft",
      });
      setAiWorkflow({ status: "complete", message: briefProvider.notice.text });
      navigate("brief");
    } catch (error) {
      setAiWorkflow({ status: "error", message: error.message || "Brief generation failed." });
      notify(error.message || "Brief generation failed.");
    }
  };

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "request", label: "Create New Brief", icon: Plus },
    { id: "projects", label: "My Briefs", icon: FolderKanban },
  ];

  const recentProjects = useMemo(() => projects
    .slice()
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))
    .slice(0, 5), [projects]);
  const notificationItems = useMemo(() => projects
    .slice()
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))
    .slice(0, 5)
    .map((project) => ({
      id: `project-${project.id}`,
      title: project.briefStatus === "Ready for Review" ? "Brief ready for review" : "Project updated",
      detail: project.name,
      date: formatProjectDate(project),
    })), [projects]);
  const unreadNotifications = notificationItems.filter((item) => !readNotificationIds.includes(item.id)).length;
  const profileName = session?.user?.user_metadata?.full_name || session?.user?.email?.split("@")[0] || "Workspace member";
  const profileInitial = profileName.slice(0, 1).toUpperCase();

  const pageTitle = {
    dashboard: "Dashboard", projects: "My Briefs", create: "Create a project",
    request: "Create a New Brief", overview: "Project overview", analysis: "Review Requirements",
    initialDraft: "Initial Project Draft", questions: "Clarification questions", client: "Client interview", brief: "Final project brief",
    settings: "Settings", help: "Help Center", profile: "My profile"
  }[page] || "Overview";

  if (!authReady) {
    return <div className="entry-page entry-auth-page"><div className="entry-auth-card"><p>Loading your workspace…</p></div></div>;
  }

  if (["landing", "login", "signup", "forgot", "reset-password"].includes(page)) {
    return <EntryExperience
      page={page}
      navigate={navigate}
      onAuthenticate={handleAuthenticate}
      onVerifySignup={handleVerifySignup}
      onPrepareSignupVerification={handlePrepareSignupVerification}
      onRequestPasswordReset={handleRequestPasswordReset}
      onUpdatePassword={handleUpdatePassword}
      authNotice={authNotice}
      supabaseConfigured={isSupabaseConfigured}
    />;
  }

  return (
    <div className={`app-shell ${page === "dashboard" ? "dashboard-shell" : ""} ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}>
      <AuroraBackground />
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <aside id="app-sidebar" className={`sidebar ${sidebarCollapsed ? "sidebar-collapsed" : ""} ${mobileNav ? "sidebar-open" : ""}`} aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-mark" title="BriefReady"><BrandLogo /></div>
          <span>brief<span className="brand-light">ready</span></span>
          <button className="icon-button sidebar-collapse-toggle" type="button" onClick={() => setSidebarCollapsed((collapsed) => !collapsed)} aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {sidebarCollapsed ? <PanelLeftOpen size={17}/> : <PanelLeftClose size={17}/>}
          </button>
          <button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18}/></button>
        </div>
        <div className="sidebar-primary-navigation">
          <div className="nav-label">WORKSPACE</div>
          <nav className="side-nav" aria-label="Workspace navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id || (id === "projects" && ["create","overview","analysis","initialDraft","questions","client","brief"].includes(page)) ? "active" : ""}`} onClick={() => id === "request" ? startNewProject() : navigate(id)} aria-label={label} title={label} aria-current={page === id ? "page" : undefined}>
              <Icon size={17} aria-hidden="true"/><span>{label}</span>
            </button>
          ))}
          </nav>
        </div>
        <section className="sidebar-recent" aria-label="Recent briefs">
          <div className="sidebar-recent-heading">
            <span className="nav-label">RECENT BRIEFS</span>
            <button className="sidebar-view-all" type="button" onClick={() => navigate("projects")} aria-label="View all briefs" title="View all briefs"><span>View all</span><ArrowUpRight size={13}/></button>
          </div>
          {projectsLoading ? <div className="sidebar-recent-loading" role="status"><LoaderCircle size={15} className="analysis-spinner" aria-hidden="true"/><span>Loading your saved briefs…</span></div> : recentProjects.length > 0 ? <div className="sidebar-recent-list">
            {recentProjects.map((project) => <div className="sidebar-project-item" key={project.id}>
              {renamingProjectId === project.id ? <form className="sidebar-project-rename" onSubmit={(event) => { event.preventDefault(); saveProjectRename(project.id); }} onKeyDown={(event) => { if (event.key === "Escape") cancelProjectRename(); }}>
                <input autoFocus aria-label={`Rename ${project.name}`} value={renameDraft} onChange={(event) => setRenameDraft(event.target.value)} />
                <button type="submit" aria-label="Save project name" title="Save"><Check size={15}/></button>
                <button type="button" onClick={cancelProjectRename} aria-label="Cancel rename" title="Cancel"><X size={15}/></button>
              </form> : <>
                <button className="sidebar-recent-item" type="button" onClick={() => openProject(project)} aria-label={`Open ${project.name}`} title={project.name}>
                  <FileText size={15} aria-hidden="true"/>
                  <span><strong>{project.name}</strong><small>{formatProjectDate(project)}</small></span>
                </button>
                <div className="sidebar-project-menu-wrap">
                  <button className="sidebar-project-menu-toggle" type="button" onClick={() => { if (sidebarCollapsed) setSidebarCollapsed(false); setSidebarProjectMenuId((openId) => openId === project.id ? null : project.id); }} aria-label={`More options for ${project.name}`} title={`More options for ${project.name}`} aria-expanded={sidebarProjectMenuId === project.id} aria-haspopup="menu">
                    <MoreHorizontal size={17}/>
                  </button>
                  {sidebarProjectMenuId === project.id && <div className="sidebar-project-menu" id={`sidebar-project-menu-${project.id}`} role="menu">
                    <button type="button" role="menuitem" onClick={() => beginProjectRename(project)}>Rename</button>
                    <button type="button" role="menuitem" className="is-danger" onClick={() => deleteProject(project)}>Delete</button>
                  </div>}
                </div>
              </>}
            </div>)}
          </div> : <div className="sidebar-recent-empty" title="No saved briefs yet."><FileText size={15} aria-hidden="true"/><span>No saved briefs yet.</span></div>}
        </section>
        <div className="sidebar-bottom">
          <nav className="side-nav sidebar-utility-nav" aria-label="Tools">
            <button className={`nav-item ${page === "settings" ? "active" : ""}`} onClick={() => navigate("settings")}><Settings size={17}/><span>Settings</span></button>
            <button className={`nav-item ${page === "help" ? "active" : ""}`} onClick={() => navigate("help")}><CircleHelp size={17}/><span>Help Center</span></button>
          </nav>
          <div className="profile-menu-wrap">
            <button className="profile-row" type="button" onClick={() => setProfileMenuOpen((open) => !open)} aria-label="Workspace account menu" title="Workspace account menu" aria-expanded={profileMenuOpen} aria-haspopup="menu">
              <div className="profile-avatar">{profileInitial}</div>
              <div className="profile-copy"><strong>{profileName}</strong><span>{session?.user?.email || "Signed-in workspace"}</span></div>
              <MoreHorizontal size={18} className="muted-icon"/>
            </button>
            {profileMenuOpen && <div className="profile-menu" role="menu">
              <button role="menuitem" onClick={() => navigate("profile")}><UserRound size={16}/><span>My profile</span></button>
              <button role="menuitem" onClick={() => navigate("settings")}><Settings size={16}/><span>Workspace preferences</span></button>
              <button role="menuitem" onClick={() => navigate("help")}><CircleHelp size={16}/><span>Help Center</span></button>
              <div className="workspace-menu-divider"/>
              <button role="menuitem" className="workspace-logout" onClick={handleSignOut}><ArrowLeft size={16}/><span>Log out</span></button>
            </div>}
          </div>
        </div>
      </aside>

      {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu" aria-expanded={mobileNav} aria-controls="app-sidebar"><Menu size={19}/></button>
            <span className="breadcrumb">Workspace</span>{page !== "request" && <><span className="crumb-slash">/</span><span className="breadcrumb-current">{pageTitle}</span></>}
          </div>
          <div className="topbar-actions">
            <div className="notification-wrap">
              <button className="icon-button notification-button" onClick={() => setNotificationsOpen((open) => !open)} aria-label="Notifications" aria-expanded={notificationsOpen}>
                <Bell size={18}/>{unreadNotifications > 0 && <i/>}
              </button>
              {notificationsOpen && <div className="notification-panel" role="dialog" aria-label="Notifications">
                <div className="notification-panel-head"><strong>Notifications</strong>{notificationItems.length > 0 && <button type="button" onClick={() => setReadNotificationIds(notificationItems.map((item) => item.id))}>Mark all read</button>}</div>
                {notificationItems.length > 0 ? <div className="notification-list">
                  {notificationItems.map((item) => <button type="button" key={item.id} onClick={() => { setReadNotificationIds((ids) => [...ids, item.id]); const project = projects.find((project) => `project-${project.id}` === item.id); if (project) openProject(project); }}>
                    <span className={readNotificationIds.includes(item.id) ? "notification-read-dot" : "notification-unread-dot"}/>
                    <span><strong>{item.title}</strong><small>{item.detail}</small><time>{item.date}</time></span>
                    <ArrowUpRight size={14}/>
                  </button>)}
                </div> : <div className="notification-empty"><CheckCheck size={18}/><strong>You're all caught up</strong><p>Brief updates will appear here as you work.</p></div>}
              </div>}
            </div>
          </div>
        </header>

        <div className="content-wrap">
          <div key={page} className={`page-transition page-transition-${page}`}>
          {page === "dashboard" && <Dashboard onCreate={startNewProject}/>}
          {page === "projects" && <Projects projects={projects} loading={projectsLoading} loadError={projectsLoadError} onCreate={startNewProject} onOpen={openProject}/>}
          {page === "create" && <CreateProject onSubmit={createProject} name={projectName} setName={setProjectName} client={clientName} setClient={setClientName} onCancel={() => navigate("dashboard")}/>}
          {page === "request" && <RequestPage request={request} setRequest={setRequest} name={projectName} setName={setProjectName} client={clientName} setClient={setClientName} onExample={(example) => { setProjectName(example.projectName); setClientName(example.clientName); setRequest(example.request); }} onAnalyze={startAnalysis} onBack={() => navigate("dashboard")}/>}
          {page === "overview" && <ProjectOverview project={activeProject} requirements={requirements} questions={questions} onAnalyze={() => navigate("analysis")} onQuestions={() => navigate(activeProject?.initialDraft?.html ? "questions" : "analysis")} onBrief={openFinalBrief}/>}
          {page === "analysis" && <AnalysisResults project={activeProject} onBack={() => navigate("request")} onInitialDraft={generateInitialDraft} onAnalysisResult={saveAnalysisResult} onAnalysisStatus={saveAnalysisStatus}/>}
          {page === "initialDraft" && <InitialDraft project={activeProject} deliverables={activeProject?.deliverables || []} onDeliverablesChange={(next) => updateDeliverables(activeProject?.id, next, "initial")} onSave={(html) => saveEditableDocument("initialDraft", html)} onBack={() => navigate("analysis")} onQuestions={() => navigate("questions")}/>}
          {page === "questions" && <Questions project={activeProject} questions={questions} setQuestions={setQuestions} onBack={() => navigate(activeProject?.initialDraft ? "initialDraft" : "analysis")} onSave={() => saveQuestions(activeProject?.id)} aiWorkflow={aiWorkflow} onBrief={generateAiBrief}/>}
          {page === "client" && <ClientPortal questions={questions} setQuestions={setQuestions} notify={notify}/>}
          {page === "brief" && <FinalBrief project={activeProject} requirements={requirements} questions={questions} deliverables={deliverables} onDeliverablesChange={(next) => updateDeliverables(activeProject?.id, next, "final")} onDocumentSave={(html) => saveEditableDocument("finalDraft", html)} onBack={() => navigate("questions")} onSave={() => saveBrief(activeProject?.id)}/>}
          {page === "settings" && <SettingsPage settings={settings} setSettings={setSettings} notify={notify}/>}
          {page === "help" && <HelpCenter onNavigate={navigate}/>}
          {page === "profile" && <ProfilePage session={session} projects={projects} onLogOut={handleSignOut} onDeleteAccount={handleDeleteAccount}/>}
          </div>
        </div>
      </main>
      <BriefReadyAssistant page={page} project={activeProject} requirements={requirements} questions={questions} />
      {toast && <div className="toast"><Check size={16}/>{toast}</div>}
    </div>
  );
}

function BriefReadyAssistant({ page, project, requirements, questions }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [nextStepPromptKey, setNextStepPromptKey] = useState(null);
  const [dismissedPromptKey, setDismissedPromptKey] = useState(null);
  const [messages, setMessages] = useState([
    { role: "assistant", content: "Hey — I’m Briefly. Ask me about this workspace, your brief, or what to clarify next." },
  ]);
  const messagesEndRef = useRef(null);
  const analysisPromptKey = project?.id
    ? `${project.id}:${(project.analysis || []).map((item) => `${item.id || item.title}:${item.status || ""}`).join("|")}`
    : null;
  const context = useMemo(() => ({
    page,
    project_name: project?.name || "",
    client_request: project?.request || "",
    requirements: (requirements || []).map((item) => `${item.status}: ${item.title}`).slice(0, 30),
    questions: (questions || []).map((item) => item.text).filter(Boolean).slice(0, 20),
  }), [page, project?.name, project?.request, requirements, questions]);

  useEffect(() => {
    if (page !== "analysis" || project?.analysisStatus !== "complete" || !analysisPromptKey) return;
    if (nextStepPromptKey === analysisPromptKey || dismissedPromptKey === analysisPromptKey) return;
    setOpen(true);
    setNextStepPromptKey(analysisPromptKey);
    setMessages((current) => current.some((message) => message.kind === "analysis-next-step" && message.promptKey === analysisPromptKey)
      ? current
      : [...current, {
        role: "assistant",
        kind: "analysis-next-step",
        promptKey: analysisPromptKey,
        content: "Your brief is ready. I can guide you through the next steps and turn unclear items into focused client questions. What would you like to do first?",
      }]);
  }, [analysisPromptKey, dismissedPromptKey, nextStepPromptKey, page, project?.analysisStatus]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const sendMessage = async (value = draft) => {
    const text = value.trim();
    if (!text || loading) return;
    const nextMessages = [...messages, { role: "user", content: text }];
    setMessages(nextMessages);
    setNextStepPromptKey(null);
    if (analysisPromptKey) setDismissedPromptKey(analysisPromptKey);
    setDraft("");
    setLoading(true);
    try {
      const response = await askAssistant(nextMessages.slice(-12), context);
      setMessages((current) => [...current, { role: "assistant", content: response.message }]);
    } catch (error) {
      setMessages((current) => [...current, {
        role: "assistant",
        content: error.status === 503
          ? "I’m almost ready — Gemini still needs to be connected for this deployment."
          : (error.message || "I couldn’t reach the helper right now. Please try again."),
      }]);
    } finally {
      setLoading(false);
    }
  };

  return <>
    {open && <section className="assistant-panel" role="dialog" aria-label="Briefly workspace helper">
      <div className="assistant-panel-head">
        <div className="assistant-title"><span className="assistant-avatar"><Bot size={16}/></span><span><strong>Briefly</strong><small>Workspace helper</small></span></div>
        <button className="assistant-close" type="button" onClick={() => setOpen(false)} aria-label="Close helper"><X size={16}/></button>
      </div>
      <div className="assistant-messages" aria-live="polite">
        {messages.map((message, index) => <div className={`assistant-message assistant-message-${message.role}`} key={`${message.role}-${index}`}>
          {message.content}
        </div>)}
        {loading && <div className="assistant-message assistant-message-assistant assistant-thinking"><span/><span/><span/></div>}
        <div ref={messagesEndRef}/>
      </div>
      {nextStepPromptKey === analysisPromptKey && <div className="assistant-prompts">
        <button type="button" onClick={() => sendMessage("Which requirements are unclear or missing, and what should I ask the client next?")}>Review unclear items</button>
        <button type="button" onClick={() => sendMessage("Guide me through the next steps for this brief.")}>Guide my next step</button>
      </div>}
      {messages.length === 1 && !nextStepPromptKey && <div className="assistant-prompts">
        <button type="button" onClick={() => sendMessage("What should I clarify next?")}>What should I clarify?</button>
        <button type="button" onClick={() => sendMessage("How does BriefReady help me?")}>How does this work?</button>
      </div>}
      <form className="assistant-composer" onSubmit={(event) => { event.preventDefault(); sendMessage(); }}>
        <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); } }} placeholder="Ask Briefly anything…" rows={1} aria-label="Ask Briefly" />
        <button type="submit" disabled={!draft.trim() || loading} aria-label="Send message"><Send size={15}/></button>
      </form>
    </section>}
    <button className={`assistant-launcher${open ? " is-open" : ""}`} type="button" onClick={() => setOpen((value) => !value)} aria-label={open ? "Close Briefly helper" : "Open Briefly helper"} aria-expanded={open}>
      <span className="assistant-launcher-icon">{open ? <X size={18}/> : <Sparkles size={18}/>}</span><span>Briefly</span>
    </button>
  </>;
}

function BrandLogo() {
  return <img className="app-logo-image" src="/briefready-logo.jpg" alt="" aria-hidden="true" />;
}

function CommandMark() {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true"><path d="M8 4.5a3.5 3.5 0 1 0 0 7h8a3.5 3.5 0 1 0-3.5-3.5v8a3.5 3.5 0 1 0 3.5-3.5H8a3.5 3.5 0 1 0 3.5 3.5v-8A3.5 3.5 0 1 0 8 11.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>;
}

function Eyebrow({ children, dot = false }) {
  return <div className="eyebrow">{dot && <span className="pulse-dot"/>}{children}</div>;
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading">
    <div>{eyebrow && <Eyebrow dot>{eyebrow}</Eyebrow>}<h1>{title}</h1><p>{description}</p></div>
    {action}
  </div>;
}

function Button({ children, variant = "primary", onClick, icon: Icon, type = "button", disabled = false }) {
  return <button type={type} className={`button button-${variant}`} onClick={onClick} disabled={disabled}>{Icon && <Icon size={16}/>}<span>{children}</span></button>;
}

function formatProjectDate(project) {
  const value = project.updatedAt || project.createdAt;
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function getProjectStatusLabel(project) {
  if (project.briefStatus === "Ready for Review") return "Ready for Review";
  return project.status === "Completed" ? "Completed" : "Draft";
}

function ProfilePage({ session, projects, onLogOut, onDeleteAccount }) {
  const [confirmation, setConfirmation] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const email = session?.user?.email || "No email available";
  const displayName = session?.user?.user_metadata?.full_name || email.split("@")[0] || "Workspace member";
  const createdAt = session?.user?.created_at ? new Date(session.user.created_at) : null;
  const memberSince = createdAt && !Number.isNaN(createdAt.getTime())
    ? createdAt.toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : "Recently";
  const analyzedBriefs = projects.filter((project) => Array.isArray(project.analysis)).length;
  const readyBriefs = projects.filter((project) => project.briefStatus === "Ready for Review" || project.status === "Completed").length;

  const removeAccount = async (event) => {
    event.preventDefault();
    setDeleteError("");
    if (confirmation.trim().toLowerCase() !== email.toLowerCase()) {
      setDeleteError("Type your account email exactly to confirm deletion.");
      return;
    }
    setDeleting(true);
    const result = await onDeleteAccount();
    if (result?.error) {
      setDeleteError(result.error);
      setDeleting(false);
    }
  };

  return <>
    <PageHeading eyebrow="ACCOUNT" title={<>My <em>profile.</em></>} description="Manage your account details and see your BriefReady activity." action={<Button variant="outline" onClick={onLogOut} icon={ArrowLeft}>Log out</Button>}/>
    <div className="profile-layout">
      <section className="surface-card profile-identity">
        <div className="profile-large-avatar">{displayName.slice(0, 1).toUpperCase()}</div>
        <Eyebrow>ACCOUNT DETAILS</Eyebrow>
        <h2>{displayName}</h2>
        <p>{email}</p>
        <span>Member since {memberSince}</span>
      </section>
      <section className="profile-stats">
        <article className="surface-card profile-stat"><Eyebrow>SAVED WORK</Eyebrow><strong>{projects.length}</strong><span>Briefs created</span></article>
        <article className="surface-card profile-stat"><Eyebrow>ANALYSIS</Eyebrow><strong>{analyzedBriefs}</strong><span>Briefs analysed</span></article>
        <article className="surface-card profile-stat"><Eyebrow>READY</Eyebrow><strong>{readyBriefs}</strong><span>Ready for review</span></article>
      </section>
      <section className="surface-card profile-security">
        <Eyebrow>ACCOUNT SECURITY</Eyebrow>
        <h2>Keep your workspace in your control.</h2>
        <p>Your projects are protected by Supabase Auth and scoped to this signed-in account.</p>
        <button type="button" className="profile-secondary-action" onClick={onLogOut}><ArrowLeft size={15}/> Log out of this workspace</button>
      </section>
      <section className="surface-card profile-danger">
        <Eyebrow>PERMANENT ACTION</Eyebrow>
        <h2>Delete account</h2>
        <p>This permanently removes your account and its saved briefs. This cannot be undone.</p>
        <form onSubmit={removeAccount}>
          <label htmlFor="delete-account-confirm">Type your email to confirm</label>
          <input id="delete-account-confirm" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} placeholder={email} autoComplete="off" />
          {deleteError && <p className="profile-delete-error" role="alert">{deleteError}</p>}
          <button type="submit" className="profile-delete-button" disabled={deleting || confirmation.trim().toLowerCase() !== email.toLowerCase()}>{deleting ? "Deleting account…" : "Delete my account"}</button>
        </form>
      </section>
    </div>
  </>;
}

function SettingsPage({ settings, setSettings, notify }) {
  const [draft, setDraft] = useState(settings);

  useEffect(() => setDraft(settings), [settings]);

  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const save = (event) => {
    event.preventDefault();
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(draft));
      setSettings(draft);
      notify("Preferences saved on this device.");
    } catch {
      notify("Your browser could not save these preferences.");
    }
  };

  return <>
    <PageHeading eyebrow="PREFERENCES" title={<>Settings <em>and preferences.</em></>} description="Adjust the appearance of your workspace and the format of new briefs."/>
    <form className="settings-layout" onSubmit={save}>
      <section className="surface-card settings-section">
        <Eyebrow>APPEARANCE</Eyebrow>
        <h2>Appearance</h2>
        <label className="settings-toggle"><span><strong>Compact spacing</strong><small>Reduce padding in workspace panels.</small></span><input type="checkbox" checked={draft.compactMode} onChange={(event) => update("compactMode", event.target.checked)}/></label>
        <label className="settings-toggle"><span><strong>Reduce motion</strong><small>Minimise interface animations and transitions.</small></span><input type="checkbox" checked={draft.reducedMotion} onChange={(event) => update("reducedMotion", event.target.checked)}/></label>
        <fieldset className="theme-settings">
          <legend>Theme</legend>
          <div className="theme-choice-list">
            {[["dark", "Dark", "Charcoal surfaces and emerald accents"], ["light", "Light", "Bright surfaces with the same emerald accent"], ["system", "System", "Follow your device appearance preference"]].map(([value, label, description]) => (
              <label className={`theme-choice${draft.theme === value ? " is-selected" : ""}`} key={value}>
                <input type="radio" name="theme" value={value} checked={draft.theme === value} onChange={() => update("theme", value)}/>
                <span><strong>{label}</strong><small>{description}</small></span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>
      <section className="surface-card settings-section">
        <Eyebrow>BRIEF PREFERENCES</Eyebrow>
        <h2>Generated briefs</h2>
        <div className="settings-grid settings-preference-grid">
          <label>Preferred brief format<select value={draft.preferredBriefFormat} onChange={(event) => update("preferredBriefFormat", event.target.value)}>{BRIEF_FORMAT_OPTIONS.map((format) => <option key={format} value={format}>{format}</option>)}</select><small className="settings-field-help">Applied to newly generated final briefs.</small></label>
        </div>
        <div className="settings-brief-toggles">
          <label className="settings-toggle"><span><strong>Show requirement statuses</strong><small>Include Confirmed, Unclear and Missing labels in new briefs.</small></span><input type="checkbox" checked={draft.showRequirementStatuses} onChange={(event) => update("showRequirementStatuses", event.target.checked)}/></label>
          <label className="settings-toggle"><span><strong>Show source quotes</strong><small>Include the original client message and exact supporting quotes.</small></span><input type="checkbox" checked={draft.showSourceQuotes} onChange={(event) => update("showSourceQuotes", event.target.checked)}/></label>
        </div>
      </section>
      <div className="settings-actions"><Button type="submit" icon={Check}>Save preferences</Button></div>
    </form>
  </>;
}

function HelpCenter({ onNavigate }) {
  const faqs = [
    ["How do I create my first brief?", "Open Create New Brief, name the project and paste the original client message. BriefReady keeps that message attached to the brief."],
    ["What does the analysis show?", "Analysis separates stated requirements from unclear or missing details. It uses only the project message and configured analysis service."],
    ["How do clarification questions work?", "Review generated questions, edit or add your own, then record the client's answers. Answered questions help determine whether a brief is ready."],
    ["Where are projects stored?", "Projects and supported preferences are saved locally in this browser. Clearing browser data removes them."],
  ];
  return <>
    <PageHeading title={<>Help <em>Center.</em></>} description="Learn how to move from a client conversation to a clear, reviewable project brief."/>
    <section className="help-grid">
      <article className="surface-card help-card"><div className="help-icon"><MessageCircle size={18}/></div><Eyebrow>GET STARTED</Eyebrow><h2>Start with the conversation</h2><p>Use the original client message rather than a summary so important wording and missing details stay visible.</p><button type="button" onClick={() => onNavigate("request")}>Open the brief editor <ArrowRight size={14}/></button></article>
      <article className="surface-card help-card"><div className="help-icon"><Sparkles size={18}/></div><Eyebrow>REVIEW</Eyebrow><h2>Check every requirement</h2><p>Confirm stated details, resolve unclear items and keep missing information explicit until the client responds.</p><button type="button" onClick={() => onNavigate("projects")}>View your briefs <ArrowRight size={14}/></button></article>
      <article className="surface-card help-card"><div className="help-icon"><Settings size={18}/></div><Eyebrow>WORKSPACE</Eyebrow><h2>Set your preferences</h2><p>Choose your workspace theme and spacing, and set how requirement statuses and source quotes appear in new briefs. Preferences are saved in this browser.</p><button type="button" onClick={() => onNavigate("settings")}>Open preferences <ArrowRight size={14}/></button></article>
    </section>
    <section className="help-faqs">
      <div className="section-head"><div><Eyebrow>COMMON QUESTIONS</Eyebrow><h2>Frequently asked questions</h2></div></div>
      {faqs.map(([question, answer]) => <details className="surface-card help-faq" key={question}><summary><span>{question}</span><ChevronDown size={16}/></summary><p>{answer}</p></details>)}
    </section>
  </>;
}

function Dashboard({ onCreate }) {
  return <section className="dashboard-welcome">
    <div className="welcome-copy">
      <h1>Welcome to <em>BriefReady.</em></h1>
      <p>Turn client conversations into clear requirements, useful questions and project briefs.</p>
      <Button onClick={onCreate} icon={Plus}>Create New Brief</Button>
    </div>
  </section>;
}

function StatCard({ label, value, note, icon: Icon, trend }) {
  return <div className="stat-card shimmer"><div className="stat-top"><span>{label}</span><Icon size={16}/></div><div className="stat-value">{value}</div><div className="stat-bottom"><span>{note}</span><small>{trend}</small></div></div>;
}

function ProjectTable({ projects, onOpen }) {
  return <div className="brief-card-grid">
    {projects.map((p) => {
      const status = getProjectStatusLabel(p);
      const description = p.summaryOnly
        ? "Loading brief details…"
        : p.briefData?.description?.trim() || p.request?.trim() || "No project description has been added yet.";
      return <article className="brief-project-card surface-card" key={p.id}>
        <div className="brief-card-head"><span className="project-symbol"><FileText size={17}/></span><StatusPill status={status}/></div>
        <h2>{p.name}</h2>
        <span className="brief-card-client">CLIENT · {p.client && p.client !== "Client not specified" ? p.client : "Not specified"}</span>
        <p className="brief-card-description">{description}</p>
        <div className="brief-card-footer"><span>Updated <strong>{formatProjectDate(p)}</strong></span><button type="button" onClick={() => onOpen(p)}>View Brief <ArrowUpRight size={14}/></button></div>
      </article>;
    })}
  </div>;
}

function StatusPill({ status }) {
  const cls = status.toLowerCase().replaceAll(" ","-");
  return <span className={`status-pill status-${cls}`}><i/>{status}</span>;
}

function Projects({ projects, loading, loadError, onCreate, onOpen }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => projects.filter(p => `${p.name} ${p.client}`.toLowerCase().includes(query.toLowerCase())), [projects, query]);
  return <>
    <PageHeading eyebrow="PROJECT LIBRARY" title={<>Your work, <em>organised.</em></>} description="Every conversation, decision and deliverable — in one workspace." action={<Button onClick={onCreate} icon={Plus}>Create project</Button>}/>
    {!loading && !loadError && <div className="toolbar"><div className="search-box"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search projects..."/></div><span className="result-count">{filtered.length} PROJECTS</span></div>}
    {loading ? <div className="brief-loading-state surface-card" role="status"><LoaderCircle size={20} className="analysis-spinner"/><div><h2>Loading your saved briefs…</h2><p>We’re syncing your workspace so your projects appear here.</p></div></div> : loadError ? <div className="brief-loading-state brief-loading-error surface-card" role="alert"><AlertCircle size={20}/><div><h2>Saved briefs couldn’t be loaded.</h2><p>{loadError}</p></div></div> : filtered.length > 0 ? <ProjectTable projects={filtered} onOpen={onOpen}/> : <div className="brief-empty-state library-empty">
      <div className="empty-file-icon"><FileText size={20}/></div>
      <div className="empty-state-copy">
        <h2>{query ? "No briefs match that search." : "No briefs yet."}</h2>
        <p>{query ? "Try another project name." : "Your saved project briefs will appear here."}</p>
      </div>
      {!query && <Button onClick={onCreate} icon={Plus}>Create Your First Brief</Button>}
    </div>}
  </>;
}

function CreateProject({ onSubmit, name, setName, client, setClient, onCancel }) {
  return <div className="form-page narrow">
    <button className="back-link" onClick={onCancel}><ArrowLeft size={15}/> Back to overview</button>
    <PageHeading eyebrow="NEW WORKSPACE" title={<>Start with <em>the basics.</em></>} description="Add a few details to create a home for this client conversation."/>
    <form className="surface-card form-card" onSubmit={onSubmit}>
      <div className="form-section-title"><span className="number-chip">01</span><div><strong>Project details</strong><small>Give this project a clear identity.</small></div></div>
      <label>Project name <span className="required">*</span><input required value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. E-commerce website redesign"/></label>
      <label>Client or organisation<input value={client} onChange={e=>setClient(e.target.value)} placeholder="e.g. Maya Studios"/></label>
      <label>Project type<select defaultValue=""><option value="" disabled>Select a category</option><option>Website</option><option>Mobile application</option><option>Branding</option><option>UI/UX design</option><option>Other</option></select></label>
      <div className="form-actions"><Button variant="ghost" onClick={onCancel}>Cancel</Button><Button type="submit" icon={ArrowRight}>Continue to request</Button></div>
    </form>
  </div>;
}

function RequestPage({ request, setRequest, name, setName, client, setClient, onExample, onAnalyze, onBack }) {
  const characters = request.length;
  const [examplesOpen, setExamplesOpen] = useState(false);

  return <div className="form-page brief-form-page">
    <button className="back-link" onClick={onBack}><ArrowLeft size={15}/> Back to workspace</button>
    <PageHeading title="Create a New Brief" description="Turn your client's message into a clear, structured project brief."/>
    <form className="new-brief-form" onSubmit={onAnalyze}>
      <section className="surface-card brief-details-card">
        <div className="form-section-title"><span className="number-chip">01</span><div><strong>Project details</strong><small>Give this client request a name.</small></div></div>
        <div className="request-meta-grid">
          <label>Project Name <span className="required">*</span><input required value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. E-commerce Website for a Clothing Brand"/></label>
          <label>Client Name <span className="optional-label">OPTIONAL</span><input value={client} onChange={e=>setClient(e.target.value)} placeholder="e.g. Maya Studios"/></label>
        </div>
      </section>
      <section className="surface-card request-editor brief-request-card">
        <div className="brief-request-heading">
          <div className="form-section-title"><span className="number-chip">02</span><div><strong>Client Request Input</strong><small>Paste the original message, email or call notes.</small></div></div>
          <FileText size={17} className="brief-request-icon"/>
        </div>
        <label className="request-label" htmlFor="client-request">Client message <span className="required">*</span></label>
        <textarea id="client-request" required value={request} onChange={e=>setRequest(e.target.value)} placeholder="Paste your client's message here... Include all the details they shared, even if they're unclear or incomplete." rows={12} aria-describedby="request-help request-count"/>
        <div className="editor-footer" id="request-count"><span>{characters.toLocaleString()} characters</span><span>{request.trim().split(/\s+/).filter(Boolean).length} words</span></div>
        <p className="request-help" id="request-help">Don't worry about organising the message. BriefReady will identify the important details for you.</p>
        <div className="example-input">
          <button className="example-toggle" type="button" onClick={() => setExamplesOpen((open) => !open)} aria-expanded={examplesOpen}>
            <Sparkles size={13}/> Try an Example <ChevronDown size={13} className={`example-chevron${examplesOpen ? " is-expanded" : ""}`}/>
          </button>
          {examplesOpen && <div className="example-options">
            <button type="button" className="example-option" onClick={() => onExample(VAGUE_EXAMPLE)}><strong>Try a Vague Example</strong><span>Business website request</span></button>
            <button type="button" className="example-option" onClick={() => onExample(DETAILED_EXAMPLE)}><strong>Try a Detailed Example</strong><span>UrbanNest real estate website</span></button>
          </div>}
        </div>
        <div className="brief-submit-row">
          <span className="submit-hint"><ShieldCheck size={14}/> Your original message stays attached to this brief.</span>
          <Button type="submit" icon={Sparkles} disabled={!request.trim()}>Analyse Request</Button>
        </div>
      </section>
    </form>
  </div>;
}

function AnalysisResults({ project, onBack, onInitialDraft, onAnalysisResult, onAnalysisStatus }) {
  const [attempt, setAttempt] = useState(0);
  const [analysis, setAnalysis] = useState(() => Array.isArray(project?.analysis)
    ? { status: "complete", findings: project.analysis, providerNotice: project.aiProvider?.notice?.text || "Provider for these saved findings is unknown." }
    : { status: "pending", findings: [] });

  useEffect(() => {
    let cancelled = false;
    const updateStatus = (next) => {
      setAnalysis(next);
      onAnalysisStatus(project?.id, next.status);
    };

    if (!project?.request?.trim()) {
      updateStatus({ status: "empty", findings: [] });
    } else if (Array.isArray(project.analysis)) {
      setAnalysis({ status: "complete", findings: project.analysis, providerNotice: project.aiProvider?.notice?.text || "Provider for these saved findings is unknown." });
    } else if (project?.remote) {
      updateStatus({ status: "loading", findings: [] });
      analyzeProject(project.id)
        .then((payload) => {
          if (cancelled) return;
          const provider = readAiProvider(payload);
          if (payload.persisted !== true || !Array.isArray(payload.items)) {
            throw new Error("The backend did not confirm that analysis findings were saved.");
          }
          const findings = (payload.items || []).map(toUiFinding);
          const generatedQuestions = (payload.clarification_questions || []).map(toUiQuestion);
          setAnalysis({ status: "complete", findings, providerNotice: provider.notice.text });
          onAnalysisResult(project.id, findings, EMPTY_BRIEF_DATA, generatedQuestions, provider);
        })
        .catch((error) => {
          if (cancelled) return;
          updateStatus({ status: "error", findings: [], message: error.message || "The analysis request failed." });
        });
    } else {
      updateStatus({ status: "error", findings: [], message: "This project is not connected to the signed-in workspace. Reopen it from My Briefs or create it again." });
    }

    return () => {
      cancelled = true;
    };
  }, [attempt, onAnalysisResult, onAnalysisStatus, project?.aiProvider, project?.analysis, project?.id, project?.remote, project?.request]);

  const counts = ANALYSIS_STATUSES.map((status) => ({
    status,
    count: analysis.findings.filter((finding) => finding.status === status).length,
  }));
  const statusLabels = {
    complete: "Analysis Complete",
    loading: "Analysing Request",
    pending: "Analysis Pending",
    error: "Analysis Error",
    empty: "Request Unavailable",
  };

  return <>
    <PageHeading
      eyebrow="REVIEW REQUIREMENTS"
      title="Review Requirements"
      description="Here's what we understood from your client's request."
      action={<span className={`analysis-status status-${analysis.status}`}><i/>{statusLabels[analysis.status]}</span>}
    />
    <div className="analysis-project-name"><span>PROJECT</span><strong>{project?.name || "Untitled brief"}</strong></div>
    {analysis.providerNotice && <div className={`ai-provider-notice${analysis.providerNotice.includes("not real AI") || analysis.providerNotice.includes("not AI inference") || analysis.providerNotice.includes("unknown") ? " is-unverified" : ""}`} role="status">{analysis.providerNotice}</div>}
    <div className={`review-summary analysis-summary${analysis.status === "complete" ? " is-complete" : ""}`}>
      {counts.map(({ status, count }) => <div className={`review-count count-${status.toLowerCase()}`} key={status}>
        <span>{status}</span><strong>{analysis.status === "complete" ? String(count).padStart(2, "0") : "—"}</strong>
      </div>)}
    </div>
    <section className="analysis-breakdown">
      <div className="section-head"><div><Eyebrow>ANALYSIS</Eyebrow><h2>Requirement Breakdown</h2></div></div>
      {analysis.status === "complete" && analysis.findings.length > 0 && <div className="review-list">
        {analysis.findings.map((finding, index) => <article className="requirement-card surface-card" key={finding.id}>
          <div className="requirement-index">{String(index + 1).padStart(2, "0")}</div>
          <div className="requirement-content">
            <div className="requirement-title-row"><h3>{finding.title}</h3><StatusPill status={finding.status}/></div>
            <p>{finding.detail}</p>
            <div className="source-quote"><span>ORIGINAL MESSAGE EVIDENCE</span>
              {finding.evidence
                ? <blockquote>{finding.evidence}</blockquote>
                : <p className="missing-evidence">{finding.status === "Missing" ? "No supporting phrase — this detail was not provided in the message." : "The analysis did not return a supporting message excerpt."}</p>}
            </div>
          </div>
        </article>)}
      </div>}
      {analysis.status === "complete" && analysis.findings.length === 0 && <div className="surface-card analysis-state-card analysis-empty-state"><FileText size={18}/><div><strong>No requirements were returned.</strong><p>The analysis completed without extracting any findings from this request.</p></div></div>}
      {analysis.status === "pending" && <div className="surface-card analysis-state-card"><Sparkles size={18}/><div><strong>Analysis is pending.</strong><p>Your original request remains available below while backend analysis is prepared.</p></div></div>}
      {analysis.status === "loading" && <div className="surface-card analysis-state-card" role="status"><LoaderCircle size={18} className="analysis-spinner"/><div><strong>Analysing your client's request…</strong><p>We're checking the message for specified, unclear and missing details.</p><span className="analysis-typing-indicator" aria-hidden="true"><i/><i/><i/></span></div></div>}
      {analysis.status === "error" && <div className="surface-card analysis-state-card analysis-error-state" role="alert"><AlertCircle size={18}/><div><strong>We couldn't analyse this request.</strong><p>{analysis.message}</p><button className="analysis-retry" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div></div>}
      {analysis.status === "empty" && <div className="surface-card analysis-state-card analysis-error-state" role="alert"><AlertCircle size={18}/><div><strong>No client request is available.</strong><p>Go back and add the original client message before viewing analysis results.</p></div></div>}
    </section>
    <details className="surface-card analysis-original-card">
      <summary><span><FileText size={16}/> Original Client Message</span><ChevronDown size={15} className="original-message-chevron"/></summary>
      <pre>{project?.request || "No original client message is available."}</pre>
    </details>
    <div className="analysis-actions">
      <Button variant="outline" onClick={onBack} icon={ArrowLeft}>Back to Edit Request</Button>
      <Button onClick={onInitialDraft} icon={FileText} disabled={analysis.status !== "complete"}>
        {project?.initialDraft ? "Open Initial Draft" : "Generate Initial Draft"}
      </Button>
    </div>
  </>;
}

function ProjectOverview({ project, requirements, questions = [], onAnalyze, onQuestions, onBrief }) {
  const confirmedCount = requirements.filter((item) => item.status === "Confirmed").length;
  const answeredCount = questions.filter(hasQuestionAnswer).length;
  const unresolvedRequirementCount = requirements.filter((item) => item.status !== "Confirmed").length;
  const unansweredQuestionCount = questions.filter((question) => !hasQuestionAnswer(question)).length;
  const workItems = requirements.length + questions.length;
  const completedItems = confirmedCount + answeredCount;
  const progress = workItems ? Math.round((completedItems / workItems) * 100) : 0;
  const openCount = unresolvedRequirementCount + unansweredQuestionCount;
  const questionCount = questions.length;
  return <>
    <button className="back-link" onClick={onBrief}><ArrowLeft size={15}/> Project workspace</button>
    <PageHeading eyebrow="PROJECT WORKSPACE" title={<>{project?.name || "Project overview"}</>} description={`${project?.client || "Client"} · Last updated ${project?.updated || "just now"}`} action={<Button onClick={onAnalyze} icon={Sparkles}>Review requirements</Button>}/>
    <div className="overview-grid">
      <div className="surface-card overview-main"><Eyebrow>PROJECT SNAPSHOT</Eyebrow><h2>Move from conversation<br/>to <em>clear decisions.</em></h2><p>Review what is known, identify what needs a decision and prepare a focused client conversation.</p><div className="overview-actions"><button onClick={onAnalyze}><FileCheck2 size={17}/><span><strong>Review requirements</strong><small>Confirmed, unclear and missing details</small></span><ArrowRight size={16}/></button><button onClick={onQuestions}><MessageCircle size={17}/><span><strong>Prepare questions</strong><small>Resolve open decisions with the client</small></span><ArrowRight size={16}/></button><button onClick={onBrief}><ClipboardList size={17}/><span><strong>View final brief</strong><small>Review scope and deliverables</small></span><ArrowRight size={16}/></button></div></div>
      <div className="surface-card overview-side"><Eyebrow>COMPLETION</Eyebrow><div className="progress-ring" style={{background:`conic-gradient(#10b981 0 ${progress}%,#252c27 ${progress}% 100%)`}}><div><strong>{progress}%</strong><small>progress</small></div></div><div className="ring-legend"><span><i className="legend-green"/> Complete</span><span><i className="legend-muted"/> Remaining</span></div><div className="side-divider"/><div className="mini-stat"><span>Requirements confirmed</span><strong>{requirements.length ? `${confirmedCount}/${requirements.length}` : "—"}</strong></div><div className="mini-stat"><span>Open decisions</span><strong>{String(openCount).padStart(2, "0")}</strong></div><div className="mini-stat"><span>Questions drafted</span><strong>{String(questionCount).padStart(2, "0")}</strong></div></div>
    </div>
  </>;
}

function EditableDocument({ html, onSave, ariaLabel }) {
  const editorRef = useRef(null);
  const timerRef = useRef(null);
  const feedbackTimerRef = useRef(null);
  const isDirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState("idle");

  useEffect(() => () => {
    window.clearTimeout(timerRef.current);
    window.clearTimeout(feedbackTimerRef.current);
  }, []);

  useEffect(() => {
    if (editorRef.current && !isDirtyRef.current) {
      editorRef.current.innerHTML = sanitizeDocumentHtml(html);
    }
  }, [html]);

  const serialize = () => {
    if (!editorRef.current) return "";
    const clone = editorRef.current.cloneNode(true);
    clone.querySelectorAll('input[type="checkbox"]').forEach((input) => {
      if (input.checked) input.setAttribute("checked", "");
      else input.removeAttribute("checked");
    });
    return sanitizeDocumentHtml(clone.innerHTML);
  };

  const showSavedFeedback = () => {
    setSaveState("saved");
    window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setSaveState("idle"), 2200);
  };

  const save = async () => {
    window.clearTimeout(timerRef.current);
    if (!editorRef.current) return;
    if (!isDirtyRef.current) {
      showSavedFeedback();
      return;
    }
    const nextHtml = serialize();
    setSaveState("saving");
    try {
      await onSave(nextHtml);
      // Keep the editor marked dirty until persistence completes. The parent
      // updates project state during the save; clearing this first lets the
      // html-sync effect replace the live contentEditable DOM, resetting the
      // caret and jumping the report back to the top while typing.
      isDirtyRef.current = false;
      setDirty(false);
      showSavedFeedback();
    } catch (error) {
      isDirtyRef.current = true;
      setDirty(true);
      setSaveState("error");
    }
  };

  const handleInput = () => {
    isDirtyRef.current = true;
    setDirty(true);
    setSaveState("idle");
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(save, 500);
  };

  const saveMessage = saveState === "saving"
    ? "Saving changes…"
    : saveState === "saved"
      ? "Changes saved."
      : saveState === "error"
        ? "Couldn’t save changes."
        : dirty
          ? "Saving edits…"
          : "Edits save automatically on this device.";

  return <>
    <article
      ref={editorRef}
      className="surface-card final-document a4-document editable-document"
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label={ariaLabel}
      aria-multiline="true"
      spellCheck={false}
      onInput={handleInput}
      onBlur={save}
    />
    <div className={`document-save-state ${saveState === "saving" || dirty ? "is-saving" : "is-saved"} ${saveState === "error" ? "has-error" : ""}`} aria-live="polite"><span>{saveMessage}</span><button className={`save-change-button is-${saveState}`} type="button" onClick={save} disabled={saveState === "saving"}>{saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Try again" : "Save changes"}</button></div>
  </>;
}

function ChecklistEditor({ deliverables, onChange, label = "Manage deliverables" }) {
  const add = () => onChange([...(deliverables || []), { id: `custom-deliverable-${Date.now()}`, title: "", completed: false, source: "custom" }]);
  return <section className="checklist-editor surface-card" aria-label={label}>
    <div className="checklist-editor-heading"><div><strong>{label}</strong><small>Only confirmed requirements are generated automatically. Add any agreed custom output here.</small></div><button type="button" className="add-deliverable-button" onClick={add}><Plus size={14}/> Add deliverable</button></div>
    {(deliverables || []).map((item, index) => <div className="checklist-editor-row" key={item.id || index}>
      <input type="checkbox" checked={Boolean(item.completed)} onChange={(event) => onChange(deliverables.map((current) => current.id === item.id ? { ...current, completed: event.target.checked } : current))} aria-label={`Mark deliverable ${index + 1} complete`} />
      <input type="text" value={item.title || ""} placeholder="Describe a deliverable" onChange={(event) => onChange(deliverables.map((current) => current.id === item.id ? { ...current, title: event.target.value } : current))} aria-label={`Deliverable ${index + 1}`} />
      <button type="button" className="deliverable-remove" onClick={() => onChange(deliverables.filter((current) => current.id !== item.id))} aria-label={`Remove deliverable ${index + 1}`}><X size={14}/></button>
    </div>)}
    {!deliverables?.length && <p className="document-muted">No deliverables yet. Add one after reviewing the confirmed requirements.</p>}
  </section>;
}

function InitialDraft({ project, onSave, onBack, onQuestions, deliverables, onDeliverablesChange }) {
  const draftHtml = project?.initialDraft?.html;
  return <>
    <button className="back-link" type="button" onClick={onBack}><ArrowLeft size={15}/> Back to Review Requirements</button>
    <PageHeading
      eyebrow="STAGE 01 / INITIAL DRAFT"
      title="Initial Project Draft"
      description="An editable A4 draft from the original client message and completed requirement analysis. Clarification questions are included without client answers."
      action={<span className="brief-status-indicator"><i/>Saved on this device</span>}
    />
    {draftHtml ? <><ChecklistEditor deliverables={deliverables} onChange={onDeliverablesChange}/><EditableDocument html={draftHtml} onSave={onSave} ariaLabel="Editable initial project draft"/></> : <div className="surface-card analysis-state-card"><AlertCircle size={18}/><div><strong>No initial draft has been generated.</strong><p>Complete the requirement analysis, then generate the draft from Review Requirements.</p></div></div>}
    <div className="document-actions">
      <Button variant="outline" onClick={() => window.print()} icon={FileText}>Export A4 PDF</Button>
      <Button onClick={onQuestions} icon={ArrowRight}>Continue to Clarification Questions</Button>
    </div>
  </>;
}

const QUESTION_CATEGORIES = ["Timeline", "Budget", "Design", "Functionality", "Content", "Technical Requirements"];

function Questions({ project, questions, setQuestions, onBack, onBrief, onSave, aiWorkflow }) {
  const [collapsedQuestions, setCollapsedQuestions] = useState({});
  const answeredCount = questions.filter((question) => getQuestionStatus(question) === "Answered").length;
  const pendingCount = questions.filter((question) => getQuestionStatus(question) === "Pending").length;
  const furtherClarificationCount = questions.filter((question) => getQuestionStatus(question) === "Needs Further Clarification").length;
  const analysisReady = Array.isArray(project?.analysis);
  const hasUnresolvedFindings = analysisReady && project.analysis.some((finding) => finding.status === "Unclear" || finding.status === "Missing");
  const updateQuestion = (id, key, value) => {
    setQuestions((old) => old.map((question) => {
      if (question.id !== id) return question;
      const updated = { ...question, [key]: value };
      if (key === "answer") updated.responseStatus = value.trim() ? "Answered" : "Pending";
      if (key === "responseStatus" && value === "Answered" && !hasQuestionAnswer(question)) updated.responseStatus = "Pending";
      return updated;
    }));
  };
  const toggleQuestion = (id) => setCollapsedQuestions((old) => ({ ...old, [id]: !old[id] }));

  return <>
    <button className="back-link" onClick={onBack}><ArrowLeft size={15}/> {project?.initialDraft ? "Back to Initial Draft" : "Back to Analysis"}</button>
    <PageHeading
      eyebrow="STAGE 02 / CLARIFICATION RESPONSES"
      title="Clarification Questions"
      description="Record the real responses received from your client. Answers are never generated automatically."
      action={<span className="brief-status-indicator"><i/>Review before final brief</span>}
    />
    <div className="questions-project-name"><span>PROJECT</span><strong>{project?.name || "Untitled brief"}</strong></div>
    <div className="print-document-heading"><strong>Clarification Questions</strong><span>{project?.name || "Untitled brief"} · {questions.length} total questions</span></div>
    <div className="questions-overview">
      <div className="question-stat surface-card"><span>TOTAL QUESTIONS</span><strong>{questions.length}</strong></div>
      <div className="question-stat surface-card answered"><span>ANSWERED</span><strong>{answeredCount}</strong></div>
      <div className="question-stat surface-card pending"><span>PENDING</span><strong>{pendingCount}</strong></div>
      <div className="question-stat surface-card needs-clarification"><span>NEEDS FURTHER CLARIFICATION</span><strong>{furtherClarificationCount}</strong></div>
    </div>
    <section className="questions-section">
      <div className="questions-section-heading">
        <div><Eyebrow>CLIENT FOLLOW-UP</Eyebrow><h2>Questions to Ask Your Client</h2></div>
      </div>
      {!analysisReady && project?.analysisStatus === "loading" && <div className="question-state-card surface-card" role="status"><LoaderCircle className="analysis-spinner" size={17}/><span>Analysis is still running. Generated questions will appear when it completes.</span></div>}
      {!analysisReady && project?.analysisStatus === "error" && <div className="question-state-card question-state-error surface-card" role="alert"><AlertCircle size={17}/><span>Analysis failed, so no generated questions are available. Go back and retry the analysis.</span></div>}
      {!analysisReady && project?.analysisStatus === "empty" && <div className="question-state-card question-state-error surface-card" role="alert"><AlertCircle size={17}/><span>No original client request is available, so no generated questions can be created.</span></div>}
      {!analysisReady && !["loading", "error", "empty"].includes(project?.analysisStatus) && <div className="question-state-card surface-card"><Sparkles size={17}/><span>Analysis is pending. No generated questions are shown until there are actual Unclear or Missing findings. You can add your own questions in the meantime.</span></div>}
      {analysisReady && questions.length === 0 && <div className="question-state-card surface-card"><Check size={17}/><span>{hasUnresolvedFindings ? "No questions are currently listed, although the analysis found details that may need follow-up. Return to review the findings." : "No clarification questions are needed based on the current analysis."}</span></div>}
      {questions.length > 0 && <div className="question-cards">
        {questions.map((question, index) => {
          const isCustom = question.source === "custom";
          const status = getQuestionStatus(question);
          return <article className="surface-card clarification-card" key={question.id}>
            <div className="clarification-card-top">
              <span className="question-number">QUESTION {String(index + 1).padStart(2, "0")}</span>
              <span className={`question-origin ${isCustom ? "origin-custom" : "origin-analysis"}`}>{isCustom ? "CUSTOM" : "FROM ANALYSIS"}</span>
              <StatusPill status={status}/>
              <button className="icon-button collapse-button" type="button" onClick={() => toggleQuestion(question.id)} aria-expanded={!collapsedQuestions[question.id]} aria-label={`${collapsedQuestions[question.id] ? "Expand" : "Minimize"} question ${index + 1}`} title={collapsedQuestions[question.id] ? "Expand question" : "Minimize question"}><ChevronDown size={15} className={collapsedQuestions[question.id] ? "" : "is-open"}/></button>
            </div>
            {!collapsedQuestions[question.id] && <>
              <div className="clarification-fields">
                <label className="clarification-field question-text-field">Question to ask
                  <textarea rows={2} value={question.text || ""} onChange={(event) => updateQuestion(question.id, "text", event.target.value)} placeholder="Write the question you want to ask the client..."/>
                </label>
                <label className="clarification-field">Category
                  <select value={QUESTION_CATEGORIES.includes(question.category) ? question.category : "Functionality"} onChange={(event) => updateQuestion(question.id, "category", event.target.value)}>
                    {QUESTION_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
              </div>
              <div className="question-rationale"><strong>RELATED REQUIREMENT</strong><p>{question.sourceFindingTitle || (isCustom ? "Custom question added by the freelancer." : "No related requirement was returned.")}</p></div>
              <label className="clarification-field question-rationale-field">Why this needs to be asked
                <textarea rows={2} value={question.rationale || ""} onChange={(event) => updateQuestion(question.id, "rationale", event.target.value)} placeholder="Explain what detail this question will clarify..."/>
              </label>
              <label className="clarification-field answer-field">Client response
                <textarea rows={3} value={question.answer || ""} onChange={(event) => updateQuestion(question.id, "answer", event.target.value)} placeholder="Record the answer you received from the client..."/>
              </label>
              <label className="clarification-field response-status-field">Response status
                <select value={status} onChange={(event) => updateQuestion(question.id, "responseStatus", event.target.value)}>
                  {QUESTION_RESPONSE_STATUSES.map((responseStatus) => <option key={responseStatus}>{responseStatus}</option>)}
                </select>
              </label>
            </>}
          </article>;
        })}
      </div>}
    </section>
    <div className="question-actions">
      <Button variant="outline" onClick={onBack} icon={ArrowLeft}>{project?.initialDraft ? "Back to Initial Draft" : "Back to Analysis"}</Button>
      <Button variant="outline" onClick={onSave} icon={Check}>Save questions</Button>
      <Button onClick={onBrief} icon={aiWorkflow?.status === "loading" ? LoaderCircle : ArrowRight} disabled={aiWorkflow?.status === "loading"}>Generate Project Brief</Button>
    </div>
  </>;
}

function ClientPortal({ questions, setQuestions, notify }) {
  const [submitted,setSubmitted] = useState(false);
  return <div className="client-page"><div className="client-brand"><div className="brand-mark"><BrandLogo/></div> brief<span className="brand-light">ready</span></div><div className="client-form surface-card"><Eyebrow dot>CLIENT CLARIFICATION</Eyebrow><h1>A few details to<br/><em>get us aligned.</em></h1><p>Your answers help us confirm the project scope before work begins. It should only take a few minutes.</p>{submitted?<div className="success-state"><div><CheckCheck size={25}/></div><h2>Thanks for the clarity.</h2><p>Your responses have been recorded in this demo. The project team can now review them.</p></div>:<form onSubmit={e=>{e.preventDefault();setSubmitted(true);notify("Demo answers submitted.");}}>{questions.map((q,i)=><label className="client-question" key={q.id}><span>QUESTION {String(i+1).padStart(2,"0")} <i className={`priority-${(q.priority || "Normal").toLowerCase()}`}>{q.priority || "Normal"} PRIORITY</i></span><strong>{q.text}</strong><textarea rows={3} placeholder="Type your answer here..." onChange={e=>setQuestions(old=>old.map(x=>x.id===q.id?{...x,answer:e.target.value}:x))}/></label>)}<Button type="submit" icon={ArrowRight}>Submit answers</Button></form>}<div className="client-privacy"><ShieldCheck size={13}/> Your answers are shared only with the project team.</div></div><div className="client-bottom">POWERED BY BRIEFREADY <span>CLARITY BEFORE YOU CREATE</span></div></div>;
}

function LegacyFinalBrief({ project, requirements, questions, deliverables, onUpdate, onBack, onSave }) {
  const analysisReady = Array.isArray(project?.analysis);
  const briefData = project?.briefData || {};
  const confirmed = requirements.filter((requirement) => requirement.status === "Confirmed");
  const unresolved = requirements.filter((requirement) => (
    requirement.status !== "Confirmed" &&
    !questions.some((question) => question.sourceFindingId === requirement.id && hasQuestionAnswer(question))
  ));
  const totalDeliverables = deliverables.filter((deliverable) => deliverable.title?.trim()).length;
  const canMarkReady = analysisReady && unresolved.length === 0 && questions.every(hasQuestionAnswer);
  const isReady = project?.briefStatus === "Ready for Review" && canMarkReady;
  const updateDeliverables = (update) => {
    const next = typeof update === "function" ? update(deliverables) : update;
    onUpdate({ deliverables: next });
  };
  const responseForCategory = (category) => questions
    .filter((question) => question.category === category && hasQuestionAnswer(question))
    .map((question) => question.answer.trim())
    .join("\n");
  const confirmedEvidence = (pattern) => {
    const finding = confirmed.find((requirement) => pattern.test(`${requirement.title} ${requirement.detail}`));
    return finding?.evidence || finding?.detail || "";
  };
  const timeline = briefData.timeline?.trim() || responseForCategory("Timeline") || confirmedEvidence(/timeline|deadline|launch|schedule|date/i) || "To be confirmed";
  const budget = briefData.budget?.trim() || responseForCategory("Budget") || confirmedEvidence(/budget|cost|price|fee|spend/i) || "To be confirmed";
  const briefStatus = isReady ? "Ready for Review" : "Draft";

  const addDeliverable = () => updateDeliverables((old) => [...old, {
    id: `custom-deliverable-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    title: "",
    completed: false,
    source: "custom",
  }]);

  return <>
    <button className="back-link" onClick={onBack}><ArrowLeft size={15}/> Back to clarification questions</button>
    <PageHeading
      eyebrow="STEP 05 / 05"
      title="Your Project Brief"
      description="Your client's requirements, organised into one clear project plan."
      action={<span className={`brief-status-indicator ${isReady ? "is-ready" : ""}`}><i/>{briefStatus}</span>}
    />
    <div className="brief-project-meta"><div><span>PROJECT</span><strong>{project?.name || "Untitled brief"}</strong></div><div><span>CLIENT</span><strong>{project?.client && project.client !== "Client not specified" ? project.client : "Not specified"}</strong></div></div>
    <div className="brief-completion-overview">
      <div className="brief-completion-stat"><span>TOTAL REQUIREMENTS</span><strong>{analysisReady ? requirements.length : "—"}</strong></div>
      <div className="brief-completion-stat confirmed"><span>CONFIRMED</span><strong>{analysisReady ? confirmed.length : "—"}</strong></div>
      <div className="brief-completion-stat unresolved"><span>UNRESOLVED DETAILS</span><strong>{analysisReady ? unresolved.length : "—"}</strong></div>
      <div className="brief-completion-stat deliverable-total"><span>DELIVERABLES</span><strong>{totalDeliverables}</strong></div>
    </div>
    <div className="brief-toolbar"><span><FileCheck2 size={15}/> PROJECT BRIEF / {briefStatus.toUpperCase()}</span><span className="draft-label">{isReady ? "READY FOR REVIEW" : "DRAFT · REVIEW BEFORE APPROVAL"}</span></div>
    <article className="surface-card final-document">
      <div className="document-top"><div className="document-brand">BRIEF<span>READY</span></div><span>PROJECT SCOPE / 01</span></div>
      <h2>{project?.name || "Project brief"}</h2>
      <p className="document-subtitle">Prepared for {project?.client && project.client !== "Client not specified" ? project.client : "Client not specified"}</p>
      <div className="document-rule"/>
      <h3>01 / Project overview</h3>
      <div className="brief-section">
        <h4>Project name</h4><p>{project?.name || "Untitled brief"}</p>
        <h4>Client</h4><p>{project?.client && project.client !== "Client not specified" ? project.client : "Not specified"}</p>
        <h4>Project description</h4>
        {briefData.description?.trim()
          ? <p>{briefData.description}</p>
          : project?.request
            ? <div className="brief-source-copy"><span>ORIGINAL CLIENT REQUEST · VERBATIM</span><p>{project.request}</p></div>
            : <p className="brief-not-provided">To be confirmed from the original client request.</p>}
      </div>
      <h3>02 / Project objectives</h3>
      {briefData.objectives?.length
        ? <ul className="brief-list">{briefData.objectives.map((objective, index) => <li key={`${index}-${objective}`}><Check size={14}/><span>{objective}</span></li>)}</ul>
        : <p className="brief-not-provided">Objectives have not been identified in the available analysis.</p>}
      <h3>03 / Scope of work</h3>
      {briefData.scope?.length
        ? <ul className="brief-list">{briefData.scope.map((item, index) => <li key={`${index}-${item}`}><Check size={14}/><span>{item}</span></li>)}</ul>
        : confirmed.length
          ? <div className="brief-scope-list">{confirmed.map((requirement) => <div key={requirement.id}><strong>{requirement.title}</strong><p>{requirement.detail}</p></div>)}</div>
          : <p className="brief-not-provided">Scope of work has not been confirmed.</p>}
      <h3>04 / Deliverables</h3>
      <div className="brief-deliverable-list">
        {deliverables.map((deliverable, index) => <div className="brief-deliverable-row" key={deliverable.id}>
          <input type="checkbox" checked={Boolean(deliverable.completed)} onChange={(event) => updateDeliverables((old) => old.map((item) => item.id === deliverable.id ? { ...item, completed: event.target.checked } : item))} aria-label={`Mark ${deliverable.title || `deliverable ${index + 1}`} complete`}/>
          <input type="text" value={deliverable.title} onChange={(event) => updateDeliverables((old) => old.map((item) => item.id === deliverable.id ? { ...item, title: event.target.value } : item))} placeholder="Describe a project deliverable" aria-label={`Deliverable ${index + 1}`}/>
          <span className="deliverable-source">{deliverable.source === "analysis" ? "FROM ANALYSIS" : "CUSTOM"}</span>
          <button type="button" className="deliverable-remove" onClick={() => updateDeliverables((old) => old.filter((item) => item.id !== deliverable.id))} aria-label={`Remove deliverable ${index + 1}`}><X size={14}/></button>
        </div>)}
      </div>
      {deliverables.length === 0 && <p className="brief-not-provided">No deliverables were identified yet. Add the expected outputs as they are agreed.</p>}
      <button type="button" className="add-deliverable-button" onClick={addDeliverable}><Plus size={14}/> Add deliverable</button>
      <h3>05 / Timeline and deadlines</h3>
      <div className="brief-data-field"><strong>Timeline</strong><p>{timeline}</p></div>
      <h3>06 / Budget and resources</h3>
      <div className="brief-data-field"><strong>Budget</strong><p>{budget}</p></div>
      <div className="brief-data-field"><strong>Resources</strong>{briefData.resources?.length ? <ul>{briefData.resources.map((resource, index) => <li key={`${index}-${resource}`}>{resource}</li>)}</ul> : <p>To be confirmed</p>}</div>
      <h3>07 / Requirements and constraints</h3>
      {briefData.constraints?.length > 0 && <div className="brief-constraints"><strong>INITIAL ANALYSIS NOTES</strong>{briefData.constraints.map((constraint, index) => <p key={`${index}-${constraint}`}>{constraint}</p>)}</div>}
      {requirements.length
        ? <div className="brief-requirement-list">{requirements.map((requirement) => {
          const answer = questions.find((question) => question.sourceFindingId === requirement.id && hasQuestionAnswer(question));
          const requirementStatus = answer ? "Answered" : requirement.status;
          return <div className="brief-requirement-row" key={requirement.id}>
            <div className="brief-requirement-heading"><strong>{requirement.title}</strong><StatusPill status={requirementStatus}/></div>
            <p>{requirement.detail}</p>
            {requirement.evidence && <blockquote>{requirement.evidence}</blockquote>}
            {answer && <div className="brief-client-answer"><span>CLIENT RESPONSE</span><p>{answer.answer}</p></div>}
          </div>;
        })}</div>
        : <p className="brief-not-provided">{analysisReady ? "No requirements were returned by the analysis." : "Analysis is pending. No requirements or constraints have been generated."}</p>}
      <h3>08 / Clarification questions</h3>
      {questions.length ? <div className="brief-questions-list">{questions.map((question) => <div className="brief-question-entry" key={question.id}>
        <strong>{question.text || "Untitled question"}</strong>
        <small>{question.category || "Functionality"} · {hasQuestionAnswer(question) ? "Answered" : "Pending"}</small>
        <p>{question.answer?.trim() || "No client response recorded yet."}</p>
      </div>)}</div> : <p className="brief-not-provided">No clarification questions have been added.</p>}
      <div className="document-signoff"><span>BRIEFREADY / PROJECT WORKSPACE</span><span>{isReady ? "READY FOR REVIEW" : "END OF DRAFT"}</span></div>
    </article>
    <div className="final-brief-actions">
      <span>{canMarkReady ? "All identified details have been reviewed." : "Resolve open questions before marking this brief ready for review."}</span>
      <div className="brief-page-actions">
        <Button variant="outline" onClick={onSave} icon={CheckCheck} disabled={!canMarkReady}>{isReady ? "Ready for Review" : "Mark Ready for Review"}</Button>
        <Button onClick={() => window.print()} icon={FileText}>Export / Print PDF</Button>
      </div>
    </div>
  </>;
}

function FinalBrief({ project, requirements, questions, deliverables, onDocumentSave, onBack, onSave, onDeliverablesChange }) {
  const analysisReady = Array.isArray(project?.analysis);
  const briefData = project?.initialDraft?.data ? {
    ...project.briefData,
    description: project.initialDraft.data.overview,
    objectives: project.initialDraft.data.objectives,
    scope: project.initialDraft.data.scope,
    deliverables: project.initialDraft.data.deliverables,
    timeline: project.initialDraft.data.timeline,
    budget: project.initialDraft.data.budget,
  } : project?.briefData || {};
  const unresolvedCount = requirements.filter((requirement) => requirement.status !== "Confirmed").length;
  const answeredCount = questions.filter((question) => getQuestionStatus(question) === "Answered").length;
  const pendingCount = questions.length - answeredCount;
  const missingCount = missingBriefFields(briefData, requirements, questions).length;
  const canMarkReady = analysisReady && unresolvedCount === 0 && pendingCount === 0 && missingCount === 0;
  const isReady = project?.briefStatus === "Ready for Review" && canMarkReady;
  const documentSource = project?.finalDraft?.html || createFinalDraftHtml(project, requirements, questions, deliverables);
  const documentHtml = syncDocumentQuestions(documentSource, questions, true, project);

  return <>
    <button className="back-link" type="button" onClick={onBack}><ArrowLeft size={15}/> Back to clarification questions</button>
    <PageHeading
      eyebrow="STAGE 03 / FINAL PROJECT BRIEF"
      title="Your Project Brief"
      description="The initial analysis and draft, together with the actual responses recorded by the freelancer."
      action={<span className={`brief-status-indicator ${isReady ? "is-ready" : ""}`}><i/>{isReady ? "Ready for Review" : "Draft · Review before approval"}</span>}
    />
    <div className="brief-completion-overview">
      <div className="brief-completion-stat"><span>REQUIREMENTS</span><strong>{analysisReady ? requirements.length : "—"}</strong></div>
      <div className="brief-completion-stat confirmed"><span>CONFIRMED</span><strong>{requirements.filter((requirement) => requirement.status === "Confirmed").length}</strong></div>
      <div className="brief-completion-stat unresolved"><span>TO BE CONFIRMED</span><strong>{unresolvedCount + pendingCount + missingCount}</strong></div>
      <div className="brief-completion-stat deliverable-total"><span>DELIVERABLES</span><strong>{deliverables.length}</strong></div>
    </div>
    <div className="brief-toolbar"><span><FileCheck2 size={15}/> PROJECT BRIEF / {isReady ? "READY FOR REVIEW" : "DRAFT"}</span><span className="draft-label">{answeredCount} of {questions.length} questions answered</span></div>
    {project?.briefProvider?.notice?.text && <div className={`ai-provider-notice${project.briefProvider.provider !== "ai" ? " is-unverified" : ""}`} role="status">{project.briefProvider.notice.text}</div>}
    {analysisReady
      ? <><ChecklistEditor deliverables={deliverables} onChange={onDeliverablesChange}/><EditableDocument html={documentHtml} onSave={onDocumentSave} ariaLabel="Editable final project brief"/></>
      : <div className="surface-card analysis-state-card"><AlertCircle size={18}/><div><strong>Requirement analysis is not complete.</strong><p>Complete the actual project analysis before creating a final brief.</p></div></div>}
    <div className="final-brief-actions">
      <span>{canMarkReady ? "All requirements are confirmed and all clarification questions are answered." : "Open, missing, or unanswered details remain. Keep them under To Be Confirmed."}</span>
      <div className="brief-page-actions">
        <Button variant="outline" onClick={onSave} icon={CheckCheck} disabled={!canMarkReady}>{isReady ? "Ready for Review" : "Mark Ready for Review"}</Button>
        <Button onClick={() => window.print()} icon={FileText}>Export A4 PDF</Button>
      </div>
    </div>
  </>;
}

export default App;
