import { useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";

export default function AuditLogPage() {
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, pages: 0 });
  const [error, setError] = useState("");

  const loadLogs = async (page = 1) => {
    setError("");
    try {
      const { data } = await apiClient.get(`/admin/audit-logs?page=${page}&limit=25`);
      setItems(data.data.items);
      setPagination(data.data.pagination);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load audit logs.");
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  return (
    <section className="user-management">
      <div className="profile-heading">
        <p className="eyebrow">ADMINISTRATOR ACTIONS</p>
        <h1 className="section-title">Audit log</h1>
        <p className="muted">Review privileged account changes and invitations.</p>
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      <section className="dashboard-panel user-list-panel">
        <div className="panel-heading">
          <div><p className="eyebrow">SECURITY HISTORY</p><h2>Recent actions <span className="list-meta">{pagination.total} total</span></h2></div>
        </div>
        <div className="table-scroll">
          <table className="users-table">
            <thead><tr><th>Time</th><th>Administrator</th><th>Action</th><th>Target</th><th>Metadata</th></tr></thead>
            <tbody>
              {items.map((item) => (
                <tr key={item._id}>
                  <td>{new Date(item.createdAt).toLocaleString("en-GB")}</td>
                  <td><strong>{item.actor?.email ?? "Unknown"}</strong><small>{item.actor?.role}</small></td>
                  <td>{item.action}</td>
                  <td>{item.targetUser?.email ?? "—"}</td>
                  <td>{Object.keys(item.metadata ?? {}).length ? JSON.stringify(item.metadata) : "—"}</td>
                </tr>
              ))}
              {items.length === 0 && <tr><td className="empty-table" colSpan="5">No audit activity has been recorded.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="pagination-row">
          <span className="list-meta">Page {pagination.page} of {Math.max(pagination.pages, 1)}</span>
          <div>
            <button className="text-button" disabled={pagination.page <= 1} onClick={() => loadLogs(pagination.page - 1)}>Previous</button>
            <button className="text-button" disabled={pagination.page >= pagination.pages} onClick={() => loadLogs(pagination.page + 1)}>Next</button>
          </div>
        </div>
      </section>
    </section>
  );
}
