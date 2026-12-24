import { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { apiClient } from "../apiClient.js";

const inviteSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.email(),
  adminRole: z.enum(["operations", "finance", "support"]),
});

export default function UserManagementPage() {
  const currentUser = useSelector((state) => state.app.user);
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, pages: 0 });
  const [filters, setFilters] = useState({ role: "", status: "", q: "" });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedDetail, setSelectedDetail] = useState(null);
  const form = useForm({
    resolver: zodResolver(inviteSchema),
    defaultValues: { fullName: "", email: "", adminRole: "operations" },
  });

  const loadUsers = useCallback(async (page = 1) => {
    setError("");
    const query = new URLSearchParams({ page: String(page), limit: "25" });
    if (filters.role) query.set("role", filters.role);
    if (filters.status) query.set("status", filters.status);
    if (filters.q.trim()) query.set("q", filters.q.trim());
    try {
      const { data } = await apiClient.get(`/admin/users?${query}`);
      setUsers(data.data.users);
      setPagination(data.data.pagination);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load users.");
    }
  }, [filters]);

  useEffect(() => { void loadUsers(); }, [loadUsers]);

  const updateStatus = async (userId, status) => {
    setError("");
    setMessage("");
    try {
      const { data } = await apiClient.patch(`/admin/users/${userId}/status`, { status });
      setMessage(data.message);
      await loadUsers(pagination.page);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not update this account.");
      await loadUsers(pagination.page);
    }
  };

  const inviteAdmin = async (values) => {
    setError("");
    setMessage("");
    try {
      const { data } = await apiClient.post("/admin/users/admins", values);
      setMessage(`Invitation sent to ${data.data.user.email}.`);
      form.reset();
      await loadUsers(pagination.page);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not invite this administrator.");
    }
  };

  const openDetails = async (userId) => {
    setError("");
    try {
      const { data } = await apiClient.get(`/admin/users/${userId}`);
      setSelectedDetail(data.data);
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not load this account.");
    }
  };

  return (
    <section className="user-management">
      <div className="profile-heading"><p className="eyebrow">PLATFORM ACCESS</p><h1 className="section-title">User management</h1><p className="muted">Review marketplace accounts and control access.</p></div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {message && <p className="form-message form-success" role="status">{message}</p>}

      <section className="dashboard-panel user-list-panel">
        <div className="panel-heading"><div><p className="eyebrow">MARKETPLACE DIRECTORY</p><h2>Accounts <span className="list-meta">{pagination.total} total</span></h2></div></div>
        <form className="user-filters" onSubmit={(event) => { event.preventDefault(); void loadUsers(1); }}>
          <label className="auth-field"><span>Search</span><input value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} placeholder="Email or phone" /></label>
          <label className="auth-field"><span>Role</span><select value={filters.role} onChange={(event) => setFilters({ ...filters, role: event.target.value })}><option value="">All roles</option><option value="customer">Customer</option><option value="provider">Provider</option><option value="admin">Admin</option><option value="super_admin">Super admin</option></select></label>
          <label className="auth-field"><span>Status</span><select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">All statuses</option><option value="pending">Pending</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="rejected">Rejected</option></select></label>
          <button className="button button-primary" type="submit">Filter</button>
        </form>
        <div className="table-scroll">
          <table className="users-table">
            <thead><tr><th>Account</th><th>Role</th><th>Status</th><th>Verified</th><th>Created</th><th>Access</th><th>Details</th></tr></thead>
            <tbody>
              {users.map((user) => {
                const self = user._id === currentUser?.id;
                const canManage = !self && user.role !== "super_admin" && (user.role !== "admin" || currentUser?.role === "super_admin");
                return (
                  <tr key={user._id}>
                    <td><strong>{user.displayName || user.email}</strong><small>{user.email}</small></td>
                    <td><span className="role-label">{user.role === "admin" ? `${user.adminRole ?? "operations"} admin` : user.role.replace("_", " ")}</span></td>
                    <td><span className={`status-pill status-${user.status}`}>{user.status}</span></td>
                    <td>{user.emailVerifiedAt ? "Email" : "—"}{user.role === "provider" && user.phoneVerifiedAt ? " · Phone" : ""}</td>
                    <td>{new Date(user.createdAt).toLocaleDateString("en-GB")}</td>
                    <td>
                      {canManage ? (
                        <select aria-label={`Change status for ${user.email}`} value={user.status} onChange={(event) => updateStatus(user._id, event.target.value)}>
                          <option value="pending">Pending</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="rejected">Rejected</option>
                        </select>
                      ) : <span className="list-meta">{self ? "You" : "Restricted"}</span>}
                    </td>
                    <td><button className="text-button" type="button" onClick={() => void openDetails(user._id)}>View</button></td>
                  </tr>
                );
              })}
              {users.length === 0 && <tr><td className="empty-table" colSpan="7">No accounts match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="pagination-row"><span className="list-meta">Page {pagination.page} of {Math.max(pagination.pages, 1)}</span><div><button className="text-button" disabled={pagination.page <= 1} onClick={() => loadUsers(pagination.page - 1)}>Previous</button><button className="text-button" disabled={pagination.page >= pagination.pages} onClick={() => loadUsers(pagination.page + 1)}>Next</button></div></div>
      </section>
      {selectedDetail && <section className="dashboard-panel account-detail-panel">
        <div className="panel-heading"><div><p className="eyebrow">ACCOUNT DETAILS</p><h2>{selectedDetail.user.displayName} · {selectedDetail.user.role.replace("_", " ")}</h2></div><button className="text-button" type="button" onClick={() => setSelectedDetail(null)}>Close</button></div>
        <p className="muted">{selectedDetail.user.email} · {selectedDetail.user.phone || "No phone"} · {selectedDetail.user.status} · Created {new Date(selectedDetail.user.createdAt).toLocaleDateString("en-GB")}</p>
        {selectedDetail.customerProfile && <div className="account-detail-grid"><div><strong>Customer profile</strong><p>{[selectedDetail.customerProfile.firstName, selectedDetail.customerProfile.lastName].filter(Boolean).join(" ") || "No additional profile information"}</p><p>Marketing consent: {selectedDetail.customerProfile.marketingConsent ? "Opted in" : "No"}</p></div><div><strong>Saved addresses</strong>{selectedDetail.addresses.map((address) => <p key={address._id}>{address.label}: {address.addressLine1}, {address.town}, {address.postcode}{address.isDefault ? " · Default" : ""}</p>)}</div></div>}
        {selectedDetail.providerProfile && <div className="account-detail-grid"><div><strong>Provider application</strong><p>Profile completion: {selectedDetail.providerProfile.profileCompletion}% · Identity: {selectedDetail.providerProfile.identityVerificationStatus} · Right to work: {selectedDetail.providerProfile.rightToWorkStatus}</p><p>Services: {selectedDetail.providerProfile.services?.join(", ") || "Not selected"}</p></div><div><strong>Qualifications and insurance</strong><p>{selectedDetail.providerProfile.qualifications?.map((item) => `${item.name} (${item.verificationStatus})`).join(", ") || "No qualifications listed"}</p><p>Insurance: {selectedDetail.providerProfile.insurance?.verificationStatus ?? "Not supplied"} · Expires {selectedDetail.providerProfile.insurance?.expiresAt ? new Date(selectedDetail.providerProfile.insurance.expiresAt).toLocaleDateString("en-GB") : "—"}</p></div></div>}
        <strong>Booking history ({selectedDetail.bookings.length})</strong>
        {selectedDetail.bookings.map((booking) => <div className="account-booking-row" key={booking._id}><span>{booking.service?.name ?? "Home service"} · {booking.status.replaceAll("_", " ")}</span><span>{new Date(booking.startAt).toLocaleDateString("en-GB")} · £{(booking.totalPence / 100).toFixed(2)}</span></div>)}
        {selectedDetail.bookings.length === 0 && <p className="muted">No booking history.</p>}
      </section>}

      {currentUser?.role === "super_admin" && (
        <section className="profile-panel invite-panel">
          <p className="eyebrow">SUPER ADMINISTRATOR</p>
          <h2>Invite an administrator</h2>
          <p className="muted">A one-time setup link will be sent by email. Public registration cannot create admin accounts; permissions follow the selected admin role.</p>
          <form className="invite-form" onSubmit={form.handleSubmit(inviteAdmin)}>
            <label className="auth-field"><span>Full name</span><input {...form.register("fullName")} />{form.formState.errors.fullName && <small className="field-error">{form.formState.errors.fullName.message}</small>}</label>
            <label className="auth-field"><span>Work email</span><input type="email" {...form.register("email")} />{form.formState.errors.email && <small className="field-error">{form.formState.errors.email.message}</small>}</label>
            <label className="auth-field"><span>Admin role</span><select {...form.register("adminRole")}><option value="operations">Operations Admin</option><option value="finance">Finance Admin</option><option value="support">Support Admin</option></select></label>
            <button className="button button-primary" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Sending…" : "Send invitation"}</button>
          </form>
        </section>
      )}
    </section>
  );
}
