export default function StatCard({ label, value, note, icon }) {
  return (
    <article className="stat-card">
      <span className="stat-icon">{icon}</span>
      <p>{label}</p>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}
