/** "▲2" against 10 counted games ago. Nothing when there is no change. */
export function Arrow({ change }: { change: number | null }) {
  if (change === null) return null
  return (
    <span
      className={change > 0 ? 'ovr-arrow is-up' : 'ovr-arrow is-down'}
      title="Against 10 counted games ago"
    >
      {change > 0 ? '▲' : '▼'}
      {Math.abs(change)}
    </span>
  )
}
