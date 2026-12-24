import { useEffect, useState } from "react";
import { apiClient } from "../apiClient.js";

const channels = [
  ["email", "Email"],
  ["sms", "SMS"],
  ["realtime", "In-app updates"],
];

export default function NotificationPreferences() {
  const [preferences, setPreferences] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient.get("/notifications/preferences")
      .then(({ data }) => { if (active) setPreferences(data.data.preferences); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.message ?? "Could not load notification preferences."); });
    return () => { active = false; };
  }, []);

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const { data } = await apiClient.patch("/notifications/preferences", preferences);
      setPreferences(data.data.preferences);
      setNotice("Notification preferences saved.");
    } catch (requestError) {
      setError(requestError.response?.data?.message ?? "Could not save notification preferences.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="dashboard-panel">
      <div className="panel-heading"><div><p className="eyebrow">ACCOUNT SETTINGS</p><h2>Notification preferences</h2></div></div>
      <p className="muted">Choose where you receive job and account updates.</p>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      {!preferences && !error ? <p className="muted">Loading preferences…</p> : preferences && <form className="auth-form" onSubmit={save}>
        {channels.map(([key, label]) => <label className="checkbox-field" key={key}>
          <input type="checkbox" checked={preferences[key]} onChange={(event) => setPreferences((current) => ({ ...current, [key]: event.target.checked }))} />
          {label}
        </label>)}
        <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save preferences"}</button>
      </form>}
    </section>
  );
}
