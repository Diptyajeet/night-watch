'use client';
import { useState } from 'react';

export function Snippet({ text }: { text: string }) {
  const [note, setNote] = useState('');
  return (
    <div>
      <pre tabIndex={0} className="overflow-x-auto border border-rule bg-raised p-4 font-mono text-sm"><code>{text}</code></pre>
      <div className="mt-3 flex items-center gap-4">
        <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(text).then(() => setNote('Copied.'), () => setNote('Could not copy. Select the line instead.'))}>Copy the line</button>
        <span role="status" className="text-faint">{note}</span>
      </div>
    </div>
  );
}
