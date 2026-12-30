export default function Editing({ notes }: { notes: string[] }) {
  return (
    <details className="rounded-xl border border-slate-700 bg-[#161b22] px-5 py-4 text-sm">
      <summary className="cursor-pointer font-medium text-sky-200">
        Who can change a shared bot?
      </summary>
      <div className="mt-3 max-w-3xl space-y-2 leading-relaxed text-slate-300">
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
    </details>
  );
}
