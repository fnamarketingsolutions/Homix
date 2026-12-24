import { useCallback, useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";

const kinds = ["banner", "landing_page", "faq", "policy", "about", "contact", "promotion"];
const emptyForm = { kind: "faq", slug: "", title: "", body: "", isPublished: false, sortOrder: 0, metadata: "{}" };

function messageFrom(error) {
  return error.response?.data?.message ?? "The content request could not be completed.";
}

export default function CmsManagementPage() {
  const [content, setContent] = useState([]);
  const [filter, setFilter] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    try {
      const { data } = await apiClient.get("/admin/cms", { params: filter ? { kind: filter } : {} });
      setContent(data.data.content);
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setLoading(false);
    }
  }, [filter]);
  useEffect(() => { void load(); }, [load]);

  const reset = () => {
    setForm(emptyForm);
    setEditingId("");
  };
  const edit = (item) => {
    setEditingId(item._id);
    setForm({
      kind: item.kind,
      slug: item.slug,
      title: item.title,
      body: item.body,
      isPublished: item.isPublished,
      sortOrder: item.sortOrder,
      metadata: JSON.stringify(item.metadata ?? {}, null, 2),
    });
    setNotice("");
  };
  const save = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    let metadata;
    try {
      metadata = JSON.parse(form.metadata || "{}");
      if (!metadata || Array.isArray(metadata) || typeof metadata !== "object") throw new Error();
    } catch {
      setError("Metadata must be a valid JSON object.");
      return;
    }
    const body = {
      kind: form.kind,
      slug: form.slug,
      title: form.title,
      body: form.body,
      isPublished: form.isPublished,
      sortOrder: Number(form.sortOrder),
      metadata,
    };
    try {
      if (editingId) await apiClient.patch(`/admin/cms/${editingId}`, body);
      else await apiClient.post("/admin/cms", body);
      setNotice(editingId ? "Content item updated." : "Content item created.");
      reset();
      await load();
    } catch (requestError) {
      setError(messageFrom(requestError));
    }
  };
  const remove = async (item) => {
    if (!window.confirm(`Delete “${item.title}”?`)) return;
    setError("");
    setNotice("");
    try {
      await apiClient.delete(`/admin/cms/${item._id}`);
      setNotice("Content item deleted.");
      if (editingId === item._id) reset();
      await load();
    } catch (requestError) {
      setError(messageFrom(requestError));
    }
  };

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  return (
    <section className="catalog-management">
      <div className="welcome-row"><div><p className="eyebrow">PUBLISHED MARKETPLACE CONTENT</p><h1>Content management</h1><p className="welcome-note">Create, edit and publish homepage, landing-page, FAQ, policy and contact content.</p></div></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      <div className="catalog-admin-grid cms-grid">
        <section className="dashboard-panel catalog-admin-section">
          <div className="panel-heading"><div><p className="eyebrow">CONTENT LIBRARY</p><h2>Items</h2></div><label className="auth-field"><span>Kind</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">All types</option>{kinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label></div>
          {loading && <p className="muted">Loading content…</p>}
          <div className="catalog-admin-list">
            {content.map((item) => <article className="catalog-admin-row" key={item._id}><div><strong>{item.title}</strong><small>{item.kind} / {item.slug} · {item.isPublished ? "Published" : "Draft"}</small></div><div className="catalog-row-actions"><button className="button button-secondary" onClick={() => edit(item)}>Edit</button><button className="text-button danger-text" onClick={() => void remove(item)}>Delete</button></div></article>)}
            {!loading && content.length === 0 && <p className="muted">No content items in this view.</p>}
          </div>
        </section>
        <form className="dashboard-panel catalog-admin-section catalog-form" onSubmit={save}>
          <p className="eyebrow">{editingId ? "EDIT CONTENT" : "NEW CONTENT"}</p><h2>{editingId ? "Update content item" : "Create content item"}</h2>
          <label className="auth-field"><span>Content type</span><select value={form.kind} onChange={(event) => update("kind", event.target.value)}>{kinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label>
          <label className="auth-field"><span>URL slug</span><input required pattern="[a-z0-9-]+" value={form.slug} onChange={(event) => update("slug", event.target.value)} /></label>
          <label className="auth-field"><span>Title</span><input required maxLength="180" value={form.title} onChange={(event) => update("title", event.target.value)} /></label>
          <label className="auth-field"><span>Body</span><textarea rows="7" maxLength="20000" value={form.body} onChange={(event) => update("body", event.target.value)} /></label>
          <label className="auth-field"><span>Metadata (JSON object)</span><textarea rows="5" value={form.metadata} onChange={(event) => update("metadata", event.target.value)} /></label>
          <label className="auth-field"><span>Sort order</span><input type="number" min="0" max="10000" value={form.sortOrder} onChange={(event) => update("sortOrder", event.target.value)} /></label>
          <label className="ops-checkbox"><input type="checkbox" checked={form.isPublished} onChange={(event) => update("isPublished", event.target.checked)} /> Publish this item</label>
          <div className="catalog-row-actions"><button className="button button-primary" type="submit">{editingId ? "Save changes" : "Create content"}</button>{editingId && <button className="button button-secondary" type="button" onClick={reset}>Cancel edit</button>}</div>
        </form>
      </div>
      <p className="analytics-caveat">Published content is exposed by the public API at <code>/api/v1/content</code>. Content body is stored as plain text; rich HTML rendering is intentionally not enabled.</p>
    </section>
  );
}
