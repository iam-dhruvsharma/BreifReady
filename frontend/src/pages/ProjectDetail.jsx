import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, Card, Input, StatusBadge, Textarea } from '../components/ui';
import { projectRequest } from '../projectApi';

export default function ProjectDetail() {
  const { projectId } = useParams();
  return <ProjectDetailContent key={projectId} projectId={projectId} />;
}

function ProjectDetailContent({ projectId }) {
  const path = '/projects/' + encodeURIComponent(projectId);
  const [project, setProject] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [body, setBody] = useState('');
  const [checklist, setChecklist] = useState([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    projectRequest(path, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setProject(result);
        setBody(result.project_briefs?.body ?? '');
        setChecklist(result.project_briefs?.checklist ?? []);
      })
      .catch((error) => { if (!controller.signal.aborted) setLoadError(error.message); });
    return () => controller.abort();
  }, [path]);

  function updateItem(index, changes) {
    setChecklist((items) => items.map((item, i) => i === index ? { ...item, ...changes } : item));
    setFeedback(null);
  }

  async function saveBrief(event) {
    event.preventDefault();
    setFeedback(null);
    const cleaned = checklist.map((item) => ({ text: item.text.trim(), checked: item.checked }));
    if (cleaned.some((item) => !item.text)) {
      setFeedback({ error: true, text: 'Fill in or remove empty checklist items.' });
      return;
    }
    setSaving(true);
    try {
      await projectRequest(path + '/brief', { method: 'PUT', payload: { body, checklist: cleaned } });
      setFeedback({ text: 'Brief saved.' });
    } catch (error) {
      setFeedback({ error: true, text: error.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Link to="/projects" className="mb-5 inline-block font-bold underline">All projects</Link>
      {loadError ? <p role="alert">{loadError}</p> : !project ? <p role="status">Loading project…</p> : (
        <>
          <h1 className="mb-5 break-words text-4xl">{project.title}</h1>
          <div className="grid items-start gap-6 md:grid-cols-2">
            <div className="min-w-0 space-y-6">
              <Card>
                <h2 className="mb-3 text-2xl">Original request</h2>
                <p className="whitespace-pre-wrap break-words">{project.original_request}</p>
              </Card>
              <Card>
                <h2 className="mb-3 text-2xl">Requirements</h2>
                {project.requirements.length ? (
                  <ul className="space-y-4">
                    {project.requirements.map((item) => (
                      <li key={item.id} className="space-y-2 break-words">
                        <StatusBadge status={item.status} />
                        <p>{item.description}</p>
                        {item.source_quote && <blockquote className="border-l-2 border-black pl-3 text-sm">{item.source_quote}</blockquote>}
                      </li>
                    ))}
                  </ul>
                ) : <p>No requirements saved yet.</p>}
              </Card>
            </div>
            <Card>
              <h2 className="mb-3 text-2xl">Project brief</h2>
              <form onSubmit={saveBrief}>
                <fieldset disabled={saving} className="min-w-0 space-y-4">
                  <Textarea label="Brief text" rows={8} maxLength={50000} value={body} onChange={(event) => {
                    setBody(event.target.value);
                    setFeedback(null);
                  }} />
                  <h3 className="text-xl">Deliverables checklist</h3>
                  {checklist.map((item, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <input type="checkbox" aria-label={'Mark item ' + (index + 1) + ' complete'} checked={item.checked}
                        onChange={(event) => updateItem(index, { checked: event.target.checked })} />
                      <Input aria-label={'Checklist item ' + (index + 1)} value={item.text} required maxLength={1000}
                        onChange={(event) => updateItem(index, { text: event.target.value })} />
                      <button type="button" className="text-sm font-bold underline" aria-label={'Remove item ' + (index + 1)}
                        onClick={() => {
                          setChecklist((items) => items.filter((_item, i) => i !== index));
                          setFeedback(null);
                        }}>Remove</button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-3">
                    <Button variant="secondary" disabled={checklist.length >= 200} onClick={() => {
                      setChecklist((items) => [...items, { text: '', checked: false }]);
                      setFeedback(null);
                    }}>Add item</Button>
                    <Button type="submit" loading={saving}>Save brief</Button>
                  </div>
                  {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
                </fieldset>
              </form>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
