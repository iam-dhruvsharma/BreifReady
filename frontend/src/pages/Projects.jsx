import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, Input, Textarea } from '../components/ui';
import { projectRequest } from '../projectApi';

export default function Projects() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState(null);
  const [listError, setListError] = useState('');
  const [offset, setOffset] = useState(0);
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    projectRequest('/projects?offset=' + offset, { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setProjects(items); })
      .catch((error) => { if (!controller.signal.aborted) setListError(error.message); });
    return () => controller.abort();
  }, [offset]);

  function loadPage(nextOffset) {
    setListError('');
    setProjects(null);
    setOffset(nextOffset);
  }

  async function createProject(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setCreateError('');
    setSaving(true);
    try {
      const project = await projectRequest('/projects', {
        method: 'POST',
        payload: { title: fields.get('title').trim(), original_request: fields.get('request') },
      });
      navigate('/projects/' + project.id);
    } catch (error) {
      setCreateError(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid items-start gap-6 md:grid-cols-[3fr_2fr]">
      <Card>
        <h1 className="mb-5 text-3xl">Create project</h1>
        <form className="space-y-4" onSubmit={createProject}>
          <Input label="Project title" name="title" maxLength={200} required />
          <Textarea label="Original client request" name="request" maxLength={50000} required />
          {createError && <p role="alert" className="text-sm text-red-700">{createError}</p>}
          <Button type="submit" loading={saving}>Create project</Button>
        </form>
      </Card>
      <Card>
        <h2 className="mb-4 text-2xl">Saved projects</h2>
        {listError ? <p role="alert">{listError}</p> : projects === null ? (
          <p role="status">Loading projects…</p>
        ) : projects.length ? (
          <ul className="space-y-3">
            {projects.map((project) => (
              <li key={project.id}>
                <Link className="break-words font-bold underline" to={'/projects/' + project.id}>{project.title}</Link>
              </li>
            ))}
          </ul>
        ) : <p>{offset === 0 ? 'No saved projects yet.' : 'No more projects.'}</p>}
        {(offset > 0 || projects?.length === 50) && (
          <div className="mt-4 flex gap-3">
            {offset > 0 && <Button variant="secondary" onClick={() => loadPage(offset - 50)}>Previous</Button>}
            {projects?.length === 50 && <Button variant="secondary" onClick={() => loadPage(offset + 50)}>Next</Button>}
          </div>
        )}
      </Card>
    </div>
  );
}
