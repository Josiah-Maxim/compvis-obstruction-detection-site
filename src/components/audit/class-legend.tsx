import { CATEGORY_LABEL, CATEGORY_ORDER, CLASS_INDEX } from "@/lib/audit/classes";

export function ClassLegend() {
  return (
    <section className="border-t border-slate-200 bg-white rounded-xl border border-slate-200 shadow-sm" aria-labelledby="class-index-title">
      <div className="mx-auto max-w-[1400px] px-3 py-8 md:px-6 md:py-10">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-2">
          <div>
            <p className="font-mono text-[11px] font-medium tracking-wider text-slate-600">Model Classes</p>
            <h2 id="class-index-title" className="mt-1 font-display text-2xl font-bold leading-tight md:text-3xl">
              Supported Detection Classes
            </h2>
          </div>
          <p className="font-mono text-[11px] font-medium tracking-wide text-slate-600">Grouped by inspection category</p>
        </div>

        <div className="mt-4 grid gap-px border border-slate-200 bg-rule md:grid-cols-2 lg:grid-cols-5">
          {CATEGORY_ORDER.map((category) => {
            const items = CLASS_INDEX.filter((definition) => definition.category === category);
            return (
              <div key={category} className="bg-white rounded-xl border border-slate-200 shadow-sm p-3">
                <h3 className="font-mono text-[11px] font-medium tracking-wide text-slate-600">{CATEGORY_LABEL[category]}</h3>
                <ul className="mt-2">
                  {items.map((definition, index) => (
                    <li
                      key={definition.label}
                      className="flex items-baseline gap-2 border-t border-slate-200/70 py-1 first:border-t-0"
                      title={definition.about}
                    >
                      <span className="w-4 shrink-0 font-mono text-[9px] tabular text-slate-600/70">{String(index + 1).padStart(2, "0")}</span>
                      <span className="text-[12px] leading-snug text-slate-900">{definition.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-600">
          These labels are registered for the audit. The deployed model&apos;s own class names take precedence; a label outside this index is still
          listed in the ledger and filed under People &amp; Context.
        </p>
      </div>
    </section>
  );
}
