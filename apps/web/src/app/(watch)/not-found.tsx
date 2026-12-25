import Link from 'next/link';

export default function Missing() {
  return (
    <div className="log pt-8 sm:pt-14">
      <div className="when" />
      <div className="entry"><h1>There is no such page in the log</h1><Link href="/" className="btn mt-6">Back to now</Link></div>
    </div>
  );
}
