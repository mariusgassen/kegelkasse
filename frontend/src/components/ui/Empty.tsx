/** Empty state: one quiet line. */
export function Empty({text}: { text: string }) {
    return <p className="text-center py-4 text-sm text-muted">{text}</p>
}
