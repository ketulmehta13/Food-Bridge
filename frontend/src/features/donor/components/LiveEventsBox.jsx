// Shows the live socket connection state and the most recent events (from useDonorSocket).
export default function LiveEventsBox({ connected, error, events }) {
  return (
    <section className="mt-6 rounded-lg border border-gray-200 bg-white p-4 text-sm">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">Live events</h2>
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full ${connected ? 'bg-green-500' : 'bg-gray-400'}`}
          title={connected ? 'connected' : 'disconnected'}
        />
        <span className="text-gray-600">{connected ? 'connected' : 'not connected'}</span>
      </div>
      {error && <p className="mt-1 text-red-700">Socket: {error} (save a dev token, then reload)</p>}

      {events.length === 0 ? (
        <p className="mt-2 text-gray-500">No events yet. They appear here as they happen.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {events.map((e, i) => (
            <li key={i} className="rounded border border-gray-100 bg-gray-50 p-2">
              <p>
                <span className="text-gray-500">{e.at.toLocaleTimeString()}</span>{' '}
                <code className="font-semibold">{e.event}</code>
                {e.payload?.title && <span> — {e.payload.title}</span>}
              </p>
              <pre className="mt-1 overflow-x-auto text-xs text-gray-700">{JSON.stringify(e.payload, null, 2)}</pre>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
