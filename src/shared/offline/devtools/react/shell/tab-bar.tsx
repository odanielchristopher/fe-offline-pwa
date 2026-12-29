/** Views of the inspector. */
export type TabKey = 'queue' | 'warnings' | 'history' | 'storage';

/** One tab with its count; `alert` paints the count as a problem. */
export type TabItem = Readonly<{
  key: TabKey;
  label: string;
  count: number;
  alert?: boolean;
}>;

type Props = {
  tabs: readonly TabItem[];
  active: TabKey;
  onChange: (tab: TabKey) => void;
};

/** Tab list of the inspector, scrolling sideways on narrow panels. */
export function TabBar({ tabs, active, onChange }: Props) {
  return (
    <div
      role="tablist"
      aria-label="Visões do inspetor"
      className="oq:flex oq:shrink-0 oq:gap-1 oq:overflow-x-auto oq:border-b oq:border-line oq:px-4"
    >
      {tabs.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={active === item.key}
          onClick={() => onChange(item.key)}
          className={`oq:flex oq:h-11 oq:shrink-0 oq:items-center oq:gap-2 oq:border-b-2 oq:px-3 oq:font-medium ${active === item.key ? 'oq:border-mint oq:text-text' : 'oq:border-transparent oq:text-muted'}`}
        >
          {item.label}
          <span
            className={`oq:min-w-5 oq:rounded-full oq:px-1.5 oq:text-center oq:text-[11px] oq:leading-[18px] ${item.alert ? 'oq:bg-failed/16 oq:text-failed-soft' : 'oq:bg-[#1C222C] oq:text-queued'}`}
          >
            {item.count}
          </span>
        </button>
      ))}
    </div>
  );
}
