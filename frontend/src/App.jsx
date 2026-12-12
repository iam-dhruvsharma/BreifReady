import { useCallback, useEffect, useMemo, useState } from "react";
import EntryExperience from "./EntryExperience.jsx";
import { loadClarifications, saveClarifications, listProjects, projectRequest, supabase, toWorkspaceProject } from "./projectApi.js";
import {
  AlertCircle, ArrowLeft, ArrowRight, ArrowUpRight, Bell,
  Check, CheckCheck, ChevronDown, CircleHelp, ClipboardList,
  FileCheck2, FileText, FolderKanban, LayoutDashboard,
  LoaderCircle, LogOut, Menu, MessageCircle, MoreHorizontal, Plus, Search, Settings, ShieldCheck,
  Sparkles, X, Zap
} from "lucide-react";

const SETTINGS_STORAGE_KEY = "briefready-settings";
const ANALYSIS_API_URL = import.meta.env.VITE_ANALYSIS_API_URL;
const ANALYSIS_STATUSES = ["Confirmed", "Unclear", "Missing"];

function parseAnalysisResponse(payload) {
  if (!payload || !Array.isArray(payload.findings)) {
    throw new Error("The analysis response must include a findings array.");
  }

  const findings = payload.findings.map((finding, index) => {
    if (
      !finding ||
      typeof finding.title !== "string" ||
      !finding.title.trim() ||
      typeof finding.explanation !== "string" ||
      !finding.explanation.trim() ||
      !ANALYSIS_STATUSES.includes(finding.status) ||
      (finding.evidence !== undefined && typeof finding.evidence !== "string")
    ) {
      throw new Error(`Analysis finding ${index + 1} has an invalid format.`);
    }

    return {
      id: finding.id ?? index,
      title: finding.title,
      detail: finding.explanation,
      status: finding.status,
      evidence: finding.evidence || "",
    };
  });

  const readText = (key) => {
    const value = payload[key];
    if (value === undefined) return "";
    if (typeof value !== "string") throw new Error(`Analysis field "${key}" must be a string.`);
    return value;
  };
  const readTextList = (key) => {
    const value = payload[key];
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      throw new Error(`Analysis field "${key}" must be an array of strings.`);
    }
    return value.filter((item) => item.trim());
  };

  return {
    findings,
    briefData: {
      description: readText("projectDescription"),
      objectives: readTextList("objectives"),
      scope: readTextList("scopeOfWork"),
      deliverables: readTextList("deliverables"),
      timeline: readText("timeline"),
      budget: readText("budget"),
      resources: readTextList("resources"),
      constraints: readTextList("constraints"),
    },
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
      category: getQuestionCategory(finding),
      rationale: finding.detail,
      answer: "",
      sent: false,
    }));
}

function hasQuestionAnswer(question) {
  return Boolean(question.text?.trim() && question.answer?.trim());
}

function App() {
  const [page, setPage] = useState("landing");
  const [session, setSession] = useState(undefined);
  const [guestMode, setGuestMode] = useState(false);
  const guestUser = { id: "guest", email: "Guest mode", user_metadata: { full_name: "Guest" } };

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") setPage("reset-password");
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function authenticate({ email, password, name, isSignup }) {
    if (!supabase) throw new Error("Configure the Supabase URL and publishable key before signing in.");
    const credentials = { email, password };
    const { data, error } = isSignup
      ? await supabase.auth.signUp({ ...credentials, options: { data: { full_name: name } } })
      : await supabase.auth.signInWithPassword(credentials);
    if (error) throw error;
    if (isSignup && !data.session && data.user?.identities && data.user.identities.length === 0) {
      return { alreadyRegistered: true };
    }
    return data.session ? { notice: "" } : { requiresVerification: true };
  }

  async function verifySignupCode({ email, token }) {
    if (!supabase) throw new Error("Configure the Supabase URL and publishable key before signing in.");
    const { error } = await supabase.auth.verifyOtp({ email, token, type: "signup" });
    if (error) throw error;
  }

  async function requestPasswordReset(email) {
    if (!supabase) throw new Error("Configure the Supabase URL and publishable key before signing in.");
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/?reset-password=1`
    });
    if (error) throw error;
  }

  async function updatePassword(password) {
    if (!supabase) throw new Error("Configure the Supabase URL and publishable key before signing in.");
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    setPage("login");
  }

  if (page === "reset-password") return <EntryExperience page={page} navigate={setPage} onAuthenticate={authenticate} onVerifySignup={verifySignupCode} onRequestPasswordReset={requestPasswordReset} onUpdatePassword={updatePassword} onGuest={() => { setGuestMode(true); setPage("dashboard"); }} />;
  if (session) return <Workspace key={session.user.id} user={session.user} isGuest={false} onSignOut={async () => {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) throw error;
    setPage("landing");
  }} />;
  if (guestMode) return <Workspace key="guest" user={guestUser} isGuest onBecomeMember={() => { setGuestMode(false); setPage("signup"); }} onSignOut={async () => { setGuestMode(false); setPage("landing"); }} />;
  return <EntryExperience page={page} navigate={setPage} onAuthenticate={authenticate} onVerifySignup={verifySignupCode} onRequestPasswordReset={requestPasswordReset} onUpdatePassword={updatePassword} onGuest={() => { setGuestMode(true); setPage("dashboard"); }} />;
}

function readSavedSettings(storageKey, user) {
  const defaults = {
    profileName: user.user_metadata?.full_name || "",
    workspaceName: "Personal Workspace",
    briefUpdates: true,
    compactMode: false,
    reducedMotion: false,
  };
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
    return {
      profileName: typeof saved.profileName === "string" ? saved.profileName : defaults.profileName,
      workspaceName: typeof saved.workspaceName === "string" ? saved.workspaceName : defaults.workspaceName,
      briefUpdates: saved.briefUpdates !== false,
      compactMode: saved.compactMode === true,
      reducedMotion: saved.reducedMotion === true,
    };
  } catch {
    return defaults;
  }
}

function Workspace({ user, isGuest, onBecomeMember, onSignOut }) {
  const [page, setPage] = useState("dashboard");
  const [projects, setProjects] = useState([]);
  const [projectsError, setProjectsError] = useState("");
  const [busy, setBusy] = useState(false);
  const settingsKey = SETTINGS_STORAGE_KEY + ":" + user.id;
  const [settings, setSettings] = useState(() => readSavedSettings(settingsKey, user));
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState([]);
  const [activeProject, setActiveProject] = useState(null);
  const requirements = Array.isArray(activeProject?.analysis) ? activeProject.analysis : [];
  const deliverables = Array.isArray(activeProject?.deliverables) ? activeProject.deliverables : [];
  const [questions, setQuestions] = useState([]);
  const [request, setRequest] = useState("");
  const [projectName, setProjectName] = useState("");
  const [clientName, setClientName] = useState("");
  const [toast, setToast] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const [filter, setFilter] = useState("All");

  useEffect(() => {
    const controller = new AbortController();
    if (isGuest) return () => controller.abort();
    listProjects(controller.signal)
      .then((records) => {
        if (!controller.signal.aborted) setProjects((current) => {
          const saved = records.map(toWorkspaceProject);
          return [...current, ...saved.filter((item) => !current.some((project) => project.id === item.id))];
        });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setProjectsError(error.message);
      });
    return () => controller.abort();
  }, [isGuest]);

  useEffect(() => {
    document.documentElement.classList.toggle("compact-mode", settings.compactMode);
    document.documentElement.classList.toggle("reduce-motion", settings.reducedMotion);
    return () => document.documentElement.classList.remove("compact-mode", "reduce-motion");
  }, [settings.compactMode, settings.reducedMotion]);

  useEffect(() => {
    const closePanels = (event) => {
      if (event.type === "keydown" && event.key === "Escape") {
        setWorkspaceOpen(false);
        setProfileMenuOpen(false);
        setNotificationsOpen(false);
        setMobileNav(false);
      }
      if (event.type === "mousedown") {
        if (!event.target.closest(".workspace-switcher-wrap")) setWorkspaceOpen(false);
        if (!event.target.closest(".profile-menu-wrap")) setProfileMenuOpen(false);
        if (!event.target.closest(".notification-wrap")) setNotificationsOpen(false);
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
    setActiveProject((project) => project?.id === activeProject.id ? { ...project, questions } : project);
    setProjects((old) => old.map((project) => project.id === activeProject.id ? { ...project, questions } : project));
  }, [activeProject?.id, questions]);

  const notify = (message) => {
    setToast(message);
    window.clearTimeout(window.__briefReadyToast);
    window.__briefReadyToast = window.setTimeout(() => setToast(""), 2600);
  };

  const navigate = (next) => {
    setPage(next);
    setMobileNav(false);
    setWorkspaceOpen(false);
    setProfileMenuOpen(false);
    setNotificationsOpen(false);
  };

  const signOut = () => {
    setWorkspaceOpen(false);
    setNotificationsOpen(false);
    setProfileMenuOpen(false);
    onSignOut().catch((error) => notify(error.message));
  };

  const beginNewBrief = () => {
    setActiveProject(null);
    setRequest("");
    setProjectName("");
    setClientName("");
    setQuestions([]);
    navigate("request");
  };

  const openProject = async (project) => {
    if (busy) return;
    setBusy(true);
    try {
      const [record, savedQuestions] = await Promise.all([
        projectRequest("/projects/" + project.id),
        loadClarifications(project.id),
      ]);
      const saved = toWorkspaceProject(record);
      setActiveProject(saved);
      setRequest(saved.request);
      setProjectName(saved.name);
      setClientName("");
      setQuestions(savedQuestions ?? questionsFromFindings(saved.analysis || []));
      navigate("overview");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  };

  const startAnalysis = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!request.trim() || !projectName.trim()) {
      notify("Enter a project name and the original client request.");
      return;
    }
    if (activeProject?.request === request && activeProject.name === projectName.trim()) {
      navigate("analysis");
      return;
    }
    setBusy(true);
    try {
      if (isGuest) {
        const project = { id: `guest-${Date.now()}`, name: projectName.trim(), client: clientName.trim() || "Client not specified", request, analysisStatus: "pending", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
        setActiveProject(project);
        setProjects([]);
        setQuestions([]);
        navigate("analysis");
        return;
      }
      const record = await projectRequest("/projects", {
        method: "POST",
        data: { title: projectName.trim(), original_request: request },
      });
      const project = { ...toWorkspaceProject(record), client: clientName.trim() || "Client not specified" };
      setActiveProject(project);
      setProjects((old) => [project, ...old.filter((item) => item.id !== project.id)]);
      setQuestions([]);
      navigate("analysis");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  };

  const saveAnalysisResult = useCallback((projectId, findings, briefData) => {
    if (projectId === null || projectId === undefined) return;
    const updateProject = (project) => {
      if (project?.id !== projectId) return project;
      const currentDeliverables = Array.isArray(project.deliverables) ? project.deliverables : [];
      const previousGenerated = new Map(currentDeliverables.filter((item) => item.source === "analysis").map((item) => [item.title, item]));
      const generatedDeliverables = briefData.deliverables.map((title, index) => {
        const previous = previousGenerated.get(title);
        return { id: previous?.id || `analysis-deliverable-${index}`, title, completed: previous?.completed || false, source: "analysis" };
      });
      const customDeliverables = currentDeliverables.filter((item) => item.source !== "analysis");
      return {
        ...project,
        analysis: findings,
        briefData,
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
      const generatedQuestions = questionsFromFindings(findings).map((question) => {
        const saved = previous.get(question.sourceFindingId);
        return saved ? { ...question, text: saved.text, category: saved.category, answer: saved.answer, sent: saved.sent } : question;
      });
      return [...generatedQuestions, ...customQuestions];
    });
  }, []);

  const updateBriefProject = useCallback((projectId, changes) => {
    if (projectId === null || projectId === undefined) return;
    setActiveProject((project) => project?.id === projectId ? { ...project, ...changes } : project);
    setProjects((old) => old.map((project) => project.id === projectId ? { ...project, ...changes } : project));
  }, []);

  const saveAnalysisStatus = useCallback((projectId, status) => {
    if (projectId === null || projectId === undefined) return;
    setActiveProject((project) => project?.id === projectId ? { ...project, analysisStatus: status } : project);
    setProjects((old) => old.map((project) => project.id === projectId ? { ...project, analysisStatus: status } : project));
  }, []);

  const saveBrief = async (project) => {
    if (!project || busy) return;
    if (isGuest) {
      notify("Create an account to save this brief and checklist.");
      return;
    }
    const checklist = deliverables.map((item) => ({ text: item.title.trim(), checked: Boolean(item.completed) }));
    if (checklist.some((item) => !item.text)) {
      notify("Fill in or remove empty deliverables before saving.");
      return;
    }
    setBusy(true);
    try {
      await projectRequest("/projects/" + project.id + "/brief", {
        method: "PUT", data: { body: project.body || "", checklist },
      });
      notify("Brief and checklist saved.");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  };

  const persistQuestions = async (continueToBrief = false) => {
    if (!activeProject || busy) return;
    if (questions.some((question) => !question.text.trim())) {
      notify("Fill in or remove blank questions before saving.");
      return;
    }
    if (isGuest) {
      if (continueToBrief) navigate("brief");
      else notify("Create an account to save questions and responses.");
      return;
    }
    setBusy(true);
    try {
      await saveClarifications(activeProject.id, questions);
      notify("Questions and responses saved.");
      if (continueToBrief) navigate("brief");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  };

  const addQuestion = () => {
    setQuestions((old) => [...old, {
      id: `custom-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      source: "custom",
      text: "",
      category: "Functionality",
      rationale: "Added manually.",
      answer: "",
      sent: false,
    }]);
  };

  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "request", label: "Create New Brief", icon: Plus },
    { id: "projects", label: "My Briefs", icon: FolderKanban },
  ];

  const notificationItems = useMemo(() => settings.briefUpdates ? projects
    .slice()
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))
    .slice(0, 5)
    .map((project) => ({
      id: `project-${project.id}`,
      title: project.briefStatus === "Ready for Review" ? "Brief ready for review" : "Project updated",
      detail: project.name,
      date: formatProjectDate(project),
    })) : [], [projects, settings.briefUpdates]);
  const unreadNotifications = notificationItems.filter((item) => !readNotificationIds.includes(item.id)).length;
  const profileInitial = settings.profileName?.trim().charAt(0).toUpperCase() || "W";
  const profileName = settings.profileName?.trim() || "Workspace Member";
  const workspaceName = settings.workspaceName?.trim() || "Personal Workspace";

  const pageTitle = {
    dashboard: "Dashboard", projects: "My Briefs", create: "Create a project",
    request: "Create a New Brief", overview: "Project overview", analysis: "Analysis Results",
    questions: "Clarification questions", client: "Client interview", brief: "Final project brief",
    settings: "Settings", help: "Help Center"
  }[page] || "Overview";

  return (
    <div className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><CommandMark /></div>
          <span>brief<span className="brand-light">ready</span></span>
          <button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18}/></button>
        </div>
        <div className="workspace-switcher-wrap">
          <button className="workspace-switcher" type="button" onClick={() => setWorkspaceOpen((open) => !open)} aria-expanded={workspaceOpen} aria-haspopup="menu">
            <div className="workspace-avatar">{workspaceName.charAt(0).toUpperCase() || "W"}</div>
            <div className="workspace-copy"><strong>{workspaceName}</strong><span>Free plan</span></div>
            <ChevronDown size={15} className="muted-icon"/>
          </button>
          {workspaceOpen && <div className="workspace-menu" role="menu">
            <button role="menuitem" onClick={() => navigate("projects")}><FolderKanban size={16}/><span>My Workspace</span></button>
            <button role="menuitem" onClick={() => navigate("settings")}><Settings size={16}/><span>Account Settings</span></button>
            <button role="menuitem" onClick={() => navigate("help")}><CircleHelp size={16}/><span>Help Center</span></button>
            <div className="workspace-menu-divider"/>
            <button role="menuitem" className="workspace-signout" onClick={signOut}><ArrowLeft size={16}/><span>Sign Out</span></button>
          </div>}
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="side-nav">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${page === id || (id === "projects" && ["create","overview","analysis","questions","client","brief"].includes(page)) ? "active" : ""}`} onClick={() => id === "request" ? beginNewBrief() : navigate(id)}>
              <Icon size={17}/><span>{label}</span>
              {id === "questions" && <span className="nav-count">{questions.length}</span>}
            </button>
          ))}
        </nav>
        <div className="nav-label tools-label">TOOLS</div>
        <button className={`nav-item ${page === "settings" ? "active" : ""}`} onClick={() => navigate("settings")}><Settings size={17}/><span>Settings</span></button>
        <button className={`nav-item ${page === "help" ? "active" : ""}`} onClick={() => navigate("help")}><CircleHelp size={17}/><span>Help center</span></button>
        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon"><Zap size={15}/></div>
            <strong>Make every brief clearer.</strong>
            <p>Keep decisions, scope and deliverables in one place.</p>
            <button onClick={() => navigate("projects")}>Explore workspace <ArrowUpRight size={13}/></button>
          </div>
          <div className="profile-menu-wrap">
            <button className="profile-row" type="button" onClick={() => setProfileMenuOpen((open) => !open)} aria-expanded={profileMenuOpen} aria-haspopup="menu">
              <div className="profile-avatar">{profileInitial}</div>
              <div className="profile-copy"><strong>{profileName}</strong><span>{user.email}</span></div>
              <MoreHorizontal size={18} className="muted-icon"/>
            </button>
            {profileMenuOpen && <div className="profile-menu" role="menu">
              <button role="menuitem" onClick={() => navigate("settings")}><Settings size={16}/><span>Account settings</span></button>
              <button role="menuitem" onClick={() => navigate("help")}><CircleHelp size={16}/><span>Help Center</span></button>
              <div className="workspace-menu-divider"/>
              <button role="menuitem" className="workspace-signout" onClick={signOut}><ArrowLeft size={16}/><span>Sign Out</span></button>
            </div>}
          </div>
        </div>
      </aside>

      {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={19}/></button>
            <span className="breadcrumb">Workspace</span><span className="crumb-slash">/</span><span className="breadcrumb-current">{pageTitle}</span>
          </div>
          <div className="topbar-actions">
            <div className="system-status"><span className="status-dot"/> Workspace overview</div>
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
            <button className="top-avatar" type="button" onClick={() => navigate("settings")} aria-label="Open account settings">{profileInitial}</button>
            <button className="signout-button" type="button" onClick={signOut}><LogOut size={16} aria-hidden="true"/><span>Sign Out</span></button>
          </div>
        </header>

        {isGuest && <div className="guest-banner" role="status">
          <div className="guest-banner-copy"><strong>Exploring as a guest</strong><span>Use the full workflow now. Create an account when you want to save briefs and client answers.</span></div>
          <button type="button" onClick={onBecomeMember}>Create account <ArrowRight size={14}/></button>
        </div>}

        <div className="content-wrap">
          {projectsError && <p role="alert">{projectsError}</p>}
          <div key={page} className={`page-transition page-transition-${page}`}>
          {page === "dashboard" && <Dashboard projects={projects} onCreate={beginNewBrief} onOpen={openProject} onNavigate={navigate}/>}
          {page === "projects" && <Projects projects={projects} onCreate={beginNewBrief} onOpen={openProject}/>}
          {page === "request" && <RequestPage request={request} setRequest={setRequest} name={projectName} setName={setProjectName} client={clientName} setClient={setClientName} onAnalyze={startAnalysis} busy={busy} onBack={() => navigate("dashboard")}/>}
          {page === "overview" && <ProjectOverview project={activeProject} requirements={requirements} questionCount={questions.length} onAnalyze={() => navigate("analysis")} onQuestions={() => navigate("questions")} onBrief={() => navigate("brief")}/>}
          {page === "analysis" && <AnalysisResults project={activeProject} isGuest={isGuest} onBack={() => navigate("request")} onQuestions={() => navigate("questions")} onAnalysisResult={saveAnalysisResult} onAnalysisStatus={saveAnalysisStatus}/>}
          {page === "questions" && <Questions project={activeProject} questions={questions} setQuestions={setQuestions} addQuestion={addQuestion} onBack={() => navigate("analysis")} onSave={() => persistQuestions()} onBrief={() => persistQuestions(true)} saving={busy}/>}
          {page === "client" && <ClientPortal questions={questions} setQuestions={setQuestions} notify={notify}/>}
          {page === "brief" && <FinalBrief project={activeProject} requirements={requirements} questions={questions} deliverables={deliverables} onUpdate={(changes) => updateBriefProject(activeProject?.id, changes)} onBack={() => navigate("questions")} onSave={() => saveBrief(activeProject)} saving={busy}/>}
          {page === "settings" && <SettingsPage settingsKey={settingsKey} email={user.email} settings={settings} setSettings={setSettings} notify={notify}/>}
          {page === "help" && <HelpCenter onNavigate={navigate} onCreate={beginNewBrief}/>}
          </div>
        </div>
      </main>
      {toast && <div className="toast"><Check size={16}/>{toast}</div>}
    </div>
  );
}

function CommandMark() {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true"><path d="M8 4.5a3.5 3.5 0 1 0 0 7h8a3.5 3.5 0 1 0-3.5-3.5v8a3.5 3.5 0 1 0 3.5-3.5H8a3.5 3.5 0 1 0 3.5 3.5v-8A3.5 3.5 0 1 0 8 11.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>;
}

function Eyebrow({ children, dot = false }) {
  return <div className="eyebrow">{dot && <span className="pulse-dot"/>}{children}</div>;
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading">
    <div><Eyebrow dot>{eyebrow}</Eyebrow><h1>{title}</h1><p>{description}</p></div>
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

function SettingsPage({ settingsKey, email, settings, setSettings, notify }) {
  const [draft, setDraft] = useState(settings);

  useEffect(() => setDraft(settings), [settings]);

  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const save = (event) => {
    event.preventDefault();
    try {
      window.localStorage.setItem(settingsKey, JSON.stringify(draft));
      setSettings(draft);
      notify("Preferences saved on this device.");
    } catch {
      notify("Your browser could not save these preferences.");
    }
  };

  return <>
    <PageHeading eyebrow="ACCOUNT & WORKSPACE" title={<>Settings <em>and preferences.</em></>} description="Manage your profile, workspace and how BriefReady appears on this device."/>
    <form className="settings-layout" onSubmit={save}>
      <section className="surface-card settings-section">
        <Eyebrow>PROFILE</Eyebrow>
        <h2>Profile details</h2>
        <div className="settings-grid">
          <label>Display name<input value={draft.profileName} onChange={(event) => update("profileName", event.target.value)} placeholder="Your name"/></label>
          <label>Sign-in email<input type="email" value={email || ""} readOnly/></label>
        </div>
      </section>
      <section className="surface-card settings-section">
        <Eyebrow>WORKSPACE</Eyebrow>
        <h2>Workspace preferences</h2>
        <div className="settings-grid">
          <label>Workspace name<input value={draft.workspaceName} onChange={(event) => update("workspaceName", event.target.value)} placeholder="Personal Workspace"/></label>
          <div className="settings-readonly"><span>Plan</span><strong>Free plan</strong></div>
        </div>
      </section>
      <section className="surface-card settings-section">
        <Eyebrow>NOTIFICATIONS</Eyebrow>
        <h2>Notification preferences</h2>
        <label className="settings-toggle"><span><strong>Brief activity</strong><small>Show recent projects in the notification panel.</small></span><input type="checkbox" checked={draft.briefUpdates} onChange={(event) => update("briefUpdates", event.target.checked)}/></label>
      </section>
      <section className="surface-card settings-section">
        <Eyebrow>APPEARANCE</Eyebrow>
        <h2>Appearance</h2>
        <label className="settings-toggle"><span><strong>Compact spacing</strong><small>Reduce padding in workspace panels.</small></span><input type="checkbox" checked={draft.compactMode} onChange={(event) => update("compactMode", event.target.checked)}/></label>
        <label className="settings-toggle"><span><strong>Reduce motion</strong><small>Minimise interface animations and transitions.</small></span><input type="checkbox" checked={draft.reducedMotion} onChange={(event) => update("reducedMotion", event.target.checked)}/></label>
        <fieldset className="theme-options">
          <legend>Theme</legend>
          <label className="theme-option is-selected">
            <input type="radio" name="theme" value="dark" checked readOnly/>
            <span className="theme-preview" aria-hidden="true"><i/><i/></span>
            <span><strong>Dark</strong><small>Current theme</small></span>
          </label>
        </fieldset>
      </section>
      <div className="settings-actions"><Button type="submit" icon={Check}>Save preferences</Button></div>
    </form>
  </>;
}

function HelpCenter({ onNavigate, onCreate }) {
  const faqs = [
    ["How do I create my first brief?", "Open Create New Brief, name the project and paste the original client message. BriefReady keeps that message attached to the brief."],
    ["What does the analysis show?", "Analysis separates stated requirements from unclear or missing details. It uses only the project message and configured analysis service."],
    ["How do clarification questions work?", "Review generated questions, edit or add your own, then record the client's answers. Answered questions help determine whether a brief is ready."],
    ["Where are projects stored?", "Projects and supported preferences are saved locally in this browser. Clearing browser data removes them."],
  ];
  return <>
    <PageHeading eyebrow="SUPPORT" title={<>Help <em>Center.</em></>} description="Learn how to move from a client conversation to a clear, reviewable project brief." action={<Button onClick={onCreate} icon={Plus}>Create a brief</Button>}/>
    <section className="help-grid">
      <article className="surface-card help-card"><div className="help-icon"><MessageCircle size={18}/></div><Eyebrow>GET STARTED</Eyebrow><h2>Start with the conversation</h2><p>Use the original client message rather than a summary so important wording and missing details stay visible.</p><button type="button" onClick={onCreate}>Open the brief editor <ArrowRight size={14}/></button></article>
      <article className="surface-card help-card"><div className="help-icon"><Sparkles size={18}/></div><Eyebrow>REVIEW</Eyebrow><h2>Check every requirement</h2><p>Confirm stated details, resolve unclear items and keep missing information explicit until the client responds.</p><button type="button" onClick={() => onNavigate("projects")}>View your briefs <ArrowRight size={14}/></button></article>
      <article className="surface-card help-card"><div className="help-icon"><Settings size={18}/></div><Eyebrow>WORKSPACE</Eyebrow><h2>Make it yours</h2><p>Set your profile, workspace name and display preferences in the account settings page.</p><button type="button" onClick={() => onNavigate("settings")}>Open settings <ArrowRight size={14}/></button></article>
    </section>
    <section className="help-faqs">
      <div className="section-head"><div><Eyebrow>COMMON QUESTIONS</Eyebrow><h2>Frequently asked questions</h2></div></div>
      {faqs.map(([question, answer]) => <details className="surface-card help-faq" key={question}><summary><span>{question}</span><ChevronDown size={16}/></summary><p>{answer}</p></details>)}
    </section>
  </>;
}

function Dashboard({ projects, onCreate, onOpen, onNavigate }) {
  return <>
    <section className="dashboard-welcome surface-card">
      <div className="welcome-copy">
        <Eyebrow dot>YOUR BRIEFREADY WORKSPACE</Eyebrow>
        <h1>Turn client conversations<br/><em>into clear project briefs.</em></h1>
        <p>Organise requirements, identify missing information and shape a useful next step with AI.</p>
        <Button onClick={onCreate} icon={Plus}>Create New Brief</Button>
      </div>
      <div className="welcome-note"><div className="welcome-note-icon"><ShieldCheck size={19}/></div><strong>Clarity before you create.</strong><span>Keep the client’s words close while you turn them into decisions, questions and a working brief.</span></div>
    </section>

    <section className="dashboard-create-card">
      <div className="create-card-icon"><FileText size={20}/></div>
      <div><Eyebrow>START HERE</Eyebrow><h2>Start a New Project Brief</h2><p>Paste your client’s message and let BriefReady organise the requirements.</p></div>
      <Button onClick={onCreate} icon={ArrowRight}>Create New Brief</Button>
    </section>

    <section className="section-block recent-briefs">
      <div className="section-head"><div><Eyebrow>YOUR WORKSPACE</Eyebrow><h2>Recent briefs</h2></div>{projects.length > 0 && <button className="text-link" onClick={() => onNavigate("projects")}>My Briefs <ArrowUpRight size={14}/></button>}</div>
      {projects.length > 0 ? <div className="recent-brief-list">{projects.slice().sort((a,b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0)).slice(0,3).map((project) => <button className="recent-brief-row" key={project.id} onClick={() => onOpen(project)}>
        <span className="recent-brief-icon"><FileText size={17}/></span><span className="recent-brief-title"><strong>{project.name}</strong><small>{formatProjectDate(project)}</small></span><span className={`brief-status ${project.status === "Completed" ? "is-complete" : "is-draft"}`}>{project.status === "Completed" ? "Completed" : "Draft"}</span><ArrowUpRight size={16} className="muted-icon"/>
      </button>)}</div> : <div className="brief-empty-state"><div className="empty-file-icon"><FileText size={20}/></div><div><strong>No briefs yet.</strong><p>Your generated project briefs will appear here.</p></div><Button variant="outline" onClick={onCreate} icon={Plus}>Create Your First Brief</Button></div>}
    </section>

    <section className="section-block how-it-works">
      <div className="section-head"><div><Eyebrow>THREE SIMPLE STEPS</Eyebrow><h2>How BriefReady works</h2></div></div>
      <div className="how-steps">
        <article><span className="step-number">01</span><div className="how-step-icon"><ClipboardList size={17}/></div><h3>Paste</h3><p>Add the client’s message or project requirements.</p></article>
        <article><span className="step-number">02</span><div className="how-step-icon"><Sparkles size={17}/></div><h3>Analyse</h3><p>AI identifies confirmed, unclear and missing information.</p></article>
        <article><span className="step-number">03</span><div className="how-step-icon"><FileCheck2 size={17}/></div><h3>Generate</h3><p>Get an editable brief, clarification questions and checklist.</p></article>
      </div>
    </section>
  </>;
}

function StatCard({ label, value, note, icon: Icon, trend }) {
  return <div className="stat-card shimmer"><div className="stat-top"><span>{label}</span><Icon size={16}/></div><div className="stat-value">{value}</div><div className="stat-bottom"><span>{note}</span><small>{trend}</small></div></div>;
}

function ProjectTable({ projects, onOpen }) {
  return <div className="brief-card-grid">
    {projects.map((p) => {
      const status = p.briefStatus === "Ready for Review" ? "Ready for Review" : (p.status === "Completed" ? "Completed" : "Draft");
      const description = p.briefData?.description?.trim() || p.request?.trim() || "";
      return <article className="brief-project-card surface-card" key={p.id}>
        <div className="brief-card-head"><span className="project-symbol"><FileText size={17}/></span><StatusPill status={status}/></div>
        <h2>{p.name}</h2>
        <span className="brief-card-client">CLIENT · {p.client && p.client !== "Client not specified" ? p.client : "Not specified"}</span>
        {description && <p className="brief-card-description">{description}</p>}
        <div className="brief-card-footer"><span>Updated <strong>{formatProjectDate(p)}</strong></span><button type="button" onClick={() => onOpen(p)}>View Brief <ArrowUpRight size={14}/></button></div>
      </article>;
    })}
  </div>;
}

function StatusPill({ status }) {
  const cls = status.toLowerCase().replaceAll(" ","-");
  return <span className={`status-pill status-${cls}`}><i/>{status}</span>;
}

function Projects({ projects, onCreate, onOpen }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => projects.filter(p => `${p.name} ${p.client}`.toLowerCase().includes(query.toLowerCase())), [projects, query]);
  return <>
    <PageHeading eyebrow="PROJECT LIBRARY" title={<>Your work, <em>organised.</em></>} description="Every conversation, decision and deliverable — in one workspace." action={<Button onClick={onCreate} icon={Plus}>Create project</Button>}/>
    <div className="toolbar"><div className="search-box"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search projects..."/></div><span className="result-count">{filtered.length} PROJECTS</span></div>
    {filtered.length > 0 ? <ProjectTable projects={filtered} onOpen={onOpen}/> : <div className="brief-empty-state library-empty"><div className="empty-file-icon"><FileText size={20}/></div><div><strong>{query ? "No briefs match that search." : "No briefs yet."}</strong><p>{query ? "Try another project name." : "Your generated project briefs will appear here."}</p></div>{!query && <Button variant="outline" onClick={onCreate} icon={Plus}>Create Your First Brief</Button>}</div>}
  </>;
}

const briefExamples = [
  {
    label: "Try a Vague Example",
    name: "Business Website Development",
    client: "Rahul Mehta",
    request: "Hi, I need a website for my business. I want it to look modern and professional, something that attracts customers. It should have information about my business and the services we provide. Maybe include some contact options too. I need it done soon, preferably within a few weeks. Let me know what you can do and how much it would cost.",
  },
  {
    label: "Try a Detailed Example",
    name: "UrbanNest Real Estate Website",
    client: "Ananya Kapoor",
    request: `Hello, I am looking to develop a professional website for my real estate agency, UrbanNest Properties. The main purpose of the website is to showcase our available residential and commercial properties and help potential buyers and tenants contact our team.
Here are the project requirements:

**1. Website Structure**
- Home page with a banner, featured properties and an introduction to our agency.
- About Us page describing our company and team.
- Property Listings page displaying available properties.
- Individual Property Details pages with images, descriptions, pricing and location.
- Contact Us page with a contact form, phone number, email and office address.

**2. Functional Requirements**
- Users should be able to search properties by location, property type and price range.
- Each property should have an image gallery.
- Users should be able to submit enquiries through a contact form.
- The website should be responsive and work properly on mobile, tablet and desktop.
- Our team should be able to add, edit and remove property listings through an admin panel.

**3. Design Preferences**
I prefer a clean, modern and minimal design. The primary colours should be navy blue, white and light grey. The website should look professional and easy to navigate. I will share our logo and a few reference websites before the design stage.

**4. Deliverables**
- Complete responsive website.
- Home, About Us, Property Listings, Property Details and Contact pages.
- Property search and filtering functionality.
- Admin panel for property management.
- Contact enquiry form.
- Basic on-page SEO setup.
- Testing across major browsers and mobile devices.
- Final source code and deployment to our hosting account.

**5. Timeline**
The project should begin on 5 January 2027.
- First design draft: 12 January 2027.
- Functional website prototype: 25 January 2027.
- Testing and revisions: 26–30 January 2027.
- Final delivery: 5 February 2027.

**6. Budget and Payment**
The total project budget is ₹45,000.
- 30% advance payment before work begins.
- 40% after approval of the functional prototype.
- 30% after final delivery and handover.

**7. Additional Information**
I will provide the company logo, property photographs, property descriptions and hosting credentials. The website should be developed using a technology stack that is suitable for future expansion. Please suggest the technology stack before development begins.

Please share the project plan and let me know if any additional information is required before we proceed.`,
  },
];

function RequestPage({ request, setRequest, name, setName, client, setClient, onAnalyze, onBack, busy }) {
  const [exampleExpanded, setExampleExpanded] = useState(false);
  const characters = request.length;

  return <div className="form-page brief-form-page">
    <button className="back-link" onClick={onBack}><ArrowLeft size={15}/> Back to workspace</button>
    <PageHeading eyebrow="CREATE NEW BRIEF" title="Create a New Brief" description="Turn your client's message into a clear, structured project brief."/>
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
          <button type="button" className="example-toggle" aria-expanded={exampleExpanded} onClick={() => setExampleExpanded(expanded => !expanded)}>
            <ChevronDown size={15} className={exampleExpanded ? "example-chevron is-expanded" : "example-chevron"}/> Try an example
          </button>
          {exampleExpanded && <div className="brief-page-actions">
            {briefExamples.map((example) => (
              <Button key={example.label} type="button" variant="outline" onClick={() => {
                setName(example.name);
                setClient(example.client);
                setRequest(example.request);
              }}>{example.label}</Button>
            ))}
          </div>}
        </div>
        <div className="brief-submit-row">
          <span className="submit-hint"><ShieldCheck size={14}/> Your original message stays attached to this brief.</span>
          <Button type="submit" icon={Sparkles} disabled={busy || !request.trim()}>{busy ? "Saving…" : "Analyse Request"}</Button>
        </div>
      </section>
    </form>
  </div>;
}

function AnalysisResults({ project, isGuest, onBack, onQuestions, onAnalysisResult, onAnalysisStatus }) {
  const [attempt, setAttempt] = useState(0);
  const [analysis, setAnalysis] = useState(() => Array.isArray(project?.analysis)
    ? { status: "complete", findings: project.analysis }
    : { status: "pending", findings: [] });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const updateStatus = (next) => {
      setAnalysis(next);
      onAnalysisStatus(project?.id, next.status);
    };

    if (!project?.request?.trim()) {
      updateStatus({ status: "empty", findings: [] });
    } else if (Array.isArray(project.analysis)) {
      setAnalysis({ status: "complete", findings: project.analysis });
    } else if (!ANALYSIS_API_URL) {
      updateStatus({ status: "pending", findings: [] });
    } else {
      updateStatus({ status: "loading", findings: [] });
      fetch(ANALYSIS_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectName: project.name,
          clientName: project.client,
          message: project.request,
        }),
        signal: controller.signal,
      })
        .then((response) => {
          if (!response.ok) throw new Error(`Analysis request failed with status ${response.status}.`);
          return response.json();
        })
        .then(parseAnalysisResponse)
        .then(async ({ findings, briefData }) => {
          if (cancelled) return;
          if (!isGuest) await projectRequest("/projects/" + project.id + "/requirements", {
            method: "PUT", signal: controller.signal,
            data: { items: findings.map((finding) => ({
              description: finding.title + (finding.detail ? " — " + finding.detail : ""),
              status: finding.status.toLowerCase(),
              source_quote: finding.status === "Missing" ? null : finding.evidence,
            })) },
          });
          if (cancelled) return;
          setAnalysis({ status: "complete", findings });
          onAnalysisResult(project.id, findings, briefData);
        })
        .catch((error) => {
          if (cancelled || error.name === "AbortError") return;
          updateStatus({ status: "error", findings: [], message: error.message || "The analysis request failed." });
        });
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [attempt, isGuest, onAnalysisResult, onAnalysisStatus, project?.analysis, project?.client, project?.id, project?.name, project?.request]);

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
      eyebrow="ANALYSIS RESULTS"
      title="Analysis Results"
      description="Here's what we understood from your client's request."
      action={<span className={`analysis-status status-${analysis.status}`}><i/>{statusLabels[analysis.status]}</span>}
    />
    <div className="analysis-project-name"><span>PROJECT</span><strong>{project?.name || "Untitled brief"}</strong></div>
    <div className="review-summary analysis-summary">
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
      {analysis.status === "pending" && <div className="surface-card analysis-state-card"><Sparkles size={18}/><div><strong>Analysis is pending.</strong><p>The analysis service isn't configured, so no findings are displayed. Your original request remains available below.</p></div></div>}
      {analysis.status === "loading" && <div className="surface-card analysis-state-card" role="status"><LoaderCircle size={18} className="analysis-spinner"/><div><strong>Analysing your client's request…</strong><p>We're checking the message for specified, unclear and missing details.</p></div></div>}
      {analysis.status === "error" && <div className="surface-card analysis-state-card analysis-error-state" role="alert"><AlertCircle size={18}/><div><strong>We couldn't analyse this request.</strong><p>{analysis.message}</p><button className="analysis-retry" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></div></div>}
      {analysis.status === "empty" && <div className="surface-card analysis-state-card analysis-error-state" role="alert"><AlertCircle size={18}/><div><strong>No client request is available.</strong><p>Go back and add the original client message before viewing analysis results.</p></div></div>}
    </section>
    <details className="surface-card analysis-original-card">
      <summary><span><FileText size={16}/> Original Client Message</span><ChevronDown size={15} className="original-message-chevron"/></summary>
      <pre>{project?.request || "No original client message is available."}</pre>
    </details>
    <div className="analysis-actions">
      <Button variant="outline" onClick={onBack} icon={ArrowLeft}>Back to Edit Request</Button>
      <Button onClick={onQuestions} icon={ArrowRight}>Review Clarification Questions</Button>
    </div>
  </>;
}

function ProjectOverview({ project, requirements, questionCount, onAnalyze, onQuestions, onBrief }) {
  const progress = project?.progress ?? 0;
  const openCount = requirements.filter((item) => item.status !== "Confirmed").length;
  return <>
    <button className="back-link" onClick={onBrief}><ArrowLeft size={15}/> Project workspace</button>
    <PageHeading eyebrow="PROJECT WORKSPACE" title={<>{project?.name || "Project overview"}</>} description={`${project?.client || "Client"} · Last updated ${project?.updated || "just now"}`} action={<Button onClick={onAnalyze} icon={Sparkles}>Review requirements</Button>}/>
    <div className="overview-grid">
      <div className="surface-card overview-main"><Eyebrow>PROJECT SNAPSHOT</Eyebrow><h2>Move from conversation<br/>to <em>clear decisions.</em></h2><p>Review what is known, identify what needs a decision and prepare a focused client conversation.</p><div className="overview-actions"><button onClick={onAnalyze}><FileCheck2 size={17}/><span><strong>Review requirements</strong><small>Confirmed, unclear and missing details</small></span><ArrowRight size={16}/></button><button onClick={onQuestions}><MessageCircle size={17}/><span><strong>Prepare questions</strong><small>Resolve open decisions with the client</small></span><ArrowRight size={16}/></button><button onClick={onBrief}><ClipboardList size={17}/><span><strong>View final brief</strong><small>Review scope and deliverables</small></span><ArrowRight size={16}/></button></div></div>
      <div className="surface-card overview-side"><Eyebrow>COMPLETION</Eyebrow><div className="progress-ring" style={{background:`conic-gradient(#10b981 0 ${progress}%,#252c27 ${progress}% 100%)`}}><div><strong>{progress}%</strong><small>progress</small></div></div><div className="ring-legend"><span><i className="legend-green"/> Reviewed</span><span><i className="legend-muted"/> Remaining</span></div><div className="side-divider"/><div className="mini-stat"><span>Requirements</span><strong>{String(requirements.length).padStart(2, "0")}</strong></div><div className="mini-stat"><span>Open decisions</span><strong>{String(openCount).padStart(2, "0")}</strong></div><div className="mini-stat"><span>Questions drafted</span><strong>{String(questionCount).padStart(2, "0")}</strong></div></div>
    </div>
  </>;
}

const QUESTION_CATEGORIES = ["Timeline", "Budget", "Design", "Functionality", "Content", "Technical Requirements"];

function Questions({ project, questions, setQuestions, addQuestion, onBack, onSave, onBrief, saving }) {
  const answeredCount = questions.filter(hasQuestionAnswer).length;
  const pendingCount = questions.length - answeredCount;
  const analysisReady = Array.isArray(project?.analysis);
  const hasUnresolvedFindings = analysisReady && project.analysis.some((finding) => finding.status === "Unclear" || finding.status === "Missing");
  const updateQuestion = (id, key, value) => {
    setQuestions((old) => old.map((question) => question.id === id ? { ...question, [key]: value } : question));
  };
  const removeQuestion = (id) => setQuestions((old) => old.filter((question) => question.id !== id));

  return <>
    <button className="back-link" onClick={onBack}><ArrowLeft size={15}/> Back to Analysis</button>
    <PageHeading
      eyebrow="STEP 04 / 05"
      title="Clarification Questions"
      description="Let's clear up the details before creating your final project brief."
      action={<div className="workflow-progress"><span>WORKFLOW PROGRESS</span><div role="progressbar" aria-label="Workflow progress" aria-valuemin="0" aria-valuemax="5" aria-valuenow="4"><i/></div><small>4 of 5</small></div>}
    />
    <div className="questions-project-name"><span>PROJECT</span><strong>{project?.name || "Untitled brief"}</strong></div>
    <div className="questions-overview">
      <div className="question-stat surface-card"><span>TOTAL QUESTIONS</span><strong>{questions.length}</strong></div>
      <div className="question-stat surface-card answered"><span>ANSWERED</span><strong>{answeredCount}</strong></div>
      <div className="question-stat surface-card pending"><span>PENDING</span><strong>{pendingCount}</strong></div>
    </div>
    <section className="questions-section">
      <div className="questions-section-heading">
        <div><Eyebrow>CLIENT FOLLOW-UP</Eyebrow><h2>Questions to Ask Your Client</h2></div>
        <Button onClick={addQuestion} icon={Plus}>Add Custom Question</Button>
      </div>
      {!analysisReady && project?.analysisStatus === "loading" && <div className="question-state-card surface-card" role="status"><LoaderCircle className="analysis-spinner" size={17}/><span>Analysis is still running. Generated questions will appear when it completes.</span></div>}
      {!analysisReady && project?.analysisStatus === "error" && <div className="question-state-card question-state-error surface-card" role="alert"><AlertCircle size={17}/><span>Analysis failed, so no generated questions are available. You can add custom questions or go back to retry.</span></div>}
      {!analysisReady && project?.analysisStatus === "empty" && <div className="question-state-card question-state-error surface-card" role="alert"><AlertCircle size={17}/><span>No original client request is available, so no generated questions can be created.</span></div>}
      {!analysisReady && !["loading", "error", "empty"].includes(project?.analysisStatus) && <div className="question-state-card surface-card"><Sparkles size={17}/><span>Analysis is pending. No generated questions are shown until there are actual Unclear or Missing findings. You can add your own questions in the meantime.</span></div>}
      {analysisReady && questions.length === 0 && <div className="question-state-card surface-card"><Check size={17}/><span>{hasUnresolvedFindings ? "No questions are currently listed, although the analysis found details that may need follow-up. Add a custom question or return to review the findings." : "No clarification questions are needed based on the current analysis. You can still add a custom question."}</span></div>}
      {questions.length > 0 && <div className="question-cards">
        {questions.map((question, index) => {
          const answered = hasQuestionAnswer(question);
          const isCustom = question.source === "custom";
          return <article className="surface-card clarification-card" key={question.id}>
            <div className="clarification-card-top">
              <span className="question-number">QUESTION {String(index + 1).padStart(2, "0")}</span>
              <span className={`question-origin ${isCustom ? "origin-custom" : "origin-analysis"}`}>{isCustom ? "CUSTOM" : "FROM ANALYSIS"}</span>
              <StatusPill status={answered ? "Answered" : "Pending"}/>
              <button className="icon-button remove-button" type="button" onClick={() => removeQuestion(question.id)} aria-label={`Remove question ${index + 1}`}><X size={15}/></button>
            </div>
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
            <div className="question-rationale"><strong>Why this matters</strong><p>{question.rationale || "Added manually for this project."}</p></div>
            <label className="clarification-field answer-field">Client response
              <textarea rows={3} value={question.answer || ""} onChange={(event) => updateQuestion(question.id, "answer", event.target.value)} placeholder="Record the answer you received from the client..."/>
            </label>
            <div className="clarification-card-footer">
              <span className={`prepared-status ${question.sent ? "is-sent" : ""}`}><i/>{question.sent ? "Marked sent outside BriefReady" : "Prepared — not sent"}</span>
              <button className="sent-toggle" type="button" aria-pressed={Boolean(question.sent)} onClick={() => updateQuestion(question.id, "sent", !question.sent)}>{question.sent ? "Mark as prepared" : "Mark as sent"}</button>
            </div>
          </article>;
        })}
      </div>}
    </section>
    <div className="question-actions">
      <Button variant="outline" onClick={onBack} icon={ArrowLeft}>Back to Analysis</Button>
      <div className="brief-page-actions">
        <Button variant="outline" onClick={onSave} icon={CheckCheck} disabled={!project || saving}>{saving ? "Saving…" : "Save questions"}</Button>
        <Button onClick={onBrief} icon={ArrowRight} disabled={!project || saving}>Generate Project Brief</Button>
      </div>
    </div>
  </>;
}

function ClientPortal({ questions, setQuestions, notify }) {
  const [submitted,setSubmitted] = useState(false);
  return <div className="client-page"><div className="client-brand"><div className="brand-mark"><CommandMark/></div> brief<span className="brand-light">ready</span></div><div className="client-form surface-card"><Eyebrow dot>CLIENT CLARIFICATION</Eyebrow><h1>A few details to<br/><em>get us aligned.</em></h1><p>Your answers help us confirm the project scope before work begins. It should only take a few minutes.</p>{submitted?<div className="success-state"><div><CheckCheck size={25}/></div><h2>Thanks for the clarity.</h2><p>Your responses have been recorded in this demo. The project team can now review them.</p></div>:<form onSubmit={e=>{e.preventDefault();setSubmitted(true);notify("Demo answers submitted.");}}>{questions.map((q,i)=><label className="client-question" key={q.id}><span>QUESTION {String(i+1).padStart(2,"0")} <i className={`priority-${(q.priority || "Normal").toLowerCase()}`}>{q.priority || "Normal"} PRIORITY</i></span><strong>{q.text}</strong><textarea rows={3} placeholder="Type your answer here..." onChange={e=>setQuestions(old=>old.map(x=>x.id===q.id?{...x,answer:e.target.value}:x))}/></label>)}<Button type="submit" icon={ArrowRight}>Submit answers</Button></form>}<div className="client-privacy"><ShieldCheck size={13}/> Your answers are shared only with the project team.</div></div></div>;
}

function FinalBrief({ project, requirements, questions, deliverables, onUpdate, onBack, onSave, saving }) {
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

  const projectTitle = project?.name || "Untitled brief";
  const client = project?.client === "Client not specified" ? "" : project?.client;

  return <section className="final-brief">
    <header className="final-brief-header">
      <button className="back-link" onClick={onBack}><ArrowLeft size={15}/> Back to clarification questions</button>
      <div className="final-brief-heading">
        <div>
          <h1>{projectTitle}</h1>
          {client && <p className="final-brief-client">Prepared for {client}</p>}
        </div>
        <div className="brief-page-actions">
          <Button variant="outline" onClick={() => window.print()} icon={FileText}>Print / PDF</Button>
          <Button onClick={onSave} icon={CheckCheck} disabled={!project || saving}>{saving ? "Saving…" : "Save brief"}</Button>
        </div>
      </div>
      <div className="brief-project-meta">
        <div><span>Project</span><strong>{projectTitle}</strong></div>
        <div><span>Client</span><strong>{client || "Not specified"}</strong></div>
      </div>
      <div className="brief-completion-overview">
        <div className="brief-completion-stat"><span>Total requirements</span><strong>{analysisReady ? requirements.length : "—"}</strong></div>
        <div className="brief-completion-stat confirmed"><span>Confirmed</span><strong>{analysisReady ? confirmed.length : "—"}</strong></div>
        <div className="brief-completion-stat unresolved"><span>Open details</span><strong>{analysisReady ? unresolved.length : "—"}</strong></div>
        <div className="brief-completion-stat deliverable-total"><span>Deliverables</span><strong>{totalDeliverables}</strong></div>
      </div>
      <div className="final-brief-summary">
        <span className={`brief-status-indicator ${isReady ? "is-ready" : ""}`}><i/>{briefStatus}</span>
        {analysisReady
          ? <><span>{confirmed.length} of {requirements.length} requirements confirmed</span><span>{unresolved.length} unresolved</span></>
          : <span>Analysis pending</span>}
      </div>
    </header>
    <article className="surface-card final-document">
      <div className="brief-print-title"><h2>{projectTitle}</h2>{client && <p>Prepared for {client}</p>}</div>
      <div className="document-top"><span>Project brief</span><span>{briefStatus}</span></div>
      <h2>{projectTitle}</h2>
      <p className="document-subtitle">Prepared for {client || "Client not specified"}</p>
      <div className="document-rule"/>
      <section className="brief-editor">
        <label htmlFor="editable-project-brief">Editable brief</label>
        <textarea id="editable-project-brief" rows={5} maxLength={50000} value={project?.body || ""} onChange={(event) => onUpdate({ body: event.target.value })} placeholder="Write a short summary of the project."/>
        <p className="brief-print-body">{project?.body}</p>
      </section>
      <h3>Project overview</h3>
      <div className="brief-section">
        <h4>Project description</h4>
        {briefData.description?.trim() && <p>{briefData.description}</p>}
        {project?.request
          ? <div className="brief-source-copy"><span>Original client request</span><p>{project.request}</p></div>
          : !briefData.description?.trim() && <p className="brief-not-provided">No client request recorded.</p>}
      </div>
      <h3>Project objectives</h3>
      {briefData.objectives?.length
        ? <ul className="brief-list">{briefData.objectives.map((objective, index) => <li key={`${index}-${objective}`}><Check size={14}/><span>{objective}</span></li>)}</ul>
        : <p className="brief-not-provided">Objectives have not been identified in the available analysis.</p>}
      <h3>Scope of work</h3>
      {briefData.scope?.length
        ? <ul className="brief-list">{briefData.scope.map((item, index) => <li key={`${index}-${item}`}><Check size={14}/><span>{item}</span></li>)}</ul>
        : confirmed.length
          ? <div className="brief-scope-list">{confirmed.map((requirement) => <div key={requirement.id}><strong>{requirement.title}</strong><p>{requirement.detail}</p></div>)}</div>
          : <p className="brief-not-provided">Scope of work has not been confirmed.</p>}
      <h3>Deliverables</h3>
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
      <h3>Timeline and deadlines</h3>
      <div className="brief-data-field"><strong>Timeline</strong><p>{timeline}</p></div>
      <h3>Budget and resources</h3>
      <div className="brief-data-field"><strong>Budget</strong><p>{budget}</p></div>
      <div className="brief-data-field"><strong>Resources</strong>{briefData.resources?.length ? <ul>{briefData.resources.map((resource, index) => <li key={`${index}-${resource}`}>{resource}</li>)}</ul> : <p>To be confirmed</p>}</div>
      <h3>Requirements and constraints</h3>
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
      <h3>Clarification questions</h3>
      {questions.length ? <div className="brief-questions-list">{questions.map((question) => <div className="brief-question-entry" key={question.id}>
        <strong>{question.text || "Untitled question"}</strong>
        <small>{question.category || "Functionality"} · {question.sent ? "Marked sent outside BriefReady" : "Prepared, not sent"} · {hasQuestionAnswer(question) ? "Answered" : "Pending"}</small>
        <p>{question.answer?.trim() || "No client response recorded yet."}</p>
      </div>)}</div> : <p className="brief-not-provided">No clarification questions have been added.</p>}
      <div className="document-signoff"><span>Project brief</span><span>{isReady ? "Ready for review" : "Draft"}</span></div>
    </article>
    <div className="final-brief-actions">
      <span>{canMarkReady ? "All identified details have been reviewed." : "Resolve open questions before marking this brief ready for review."}</span>
      <div className="brief-page-actions">
        <Button variant="outline" onClick={onSave} icon={CheckCheck} disabled={!project || saving}>{saving ? "Saving…" : "Save brief"}</Button>
        <Button onClick={() => window.print()} icon={FileText}>Export / Print PDF</Button>
      </div>
    </div>
  </section>;
}

export default App;
