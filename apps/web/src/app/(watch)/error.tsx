'use client';

export default function Failed({ reset }: { reset: () => void }) {
  return (
    <div className="log pt-8 sm:pt-14" role="alert">
      <div className="when" />
      <div className="entry">
        <h1>The log cannot be read right now</h1>
        <p className="mt-3 text-faint">The dashboard could not reach the Night Watch API. Checks and alerts run separately and may be fine.</p>
        <button type="button" onClick={reset} className="btn btn-main mt-6">Try again</button>
      </div>
    </div>
  );
}
